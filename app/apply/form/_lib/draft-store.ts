import type { FileInfo } from '@/lib/portal/data/shared';
import { validateAnswers } from '@/lib/portal/form/validate';
import {
  MAX_UPLOAD_BYTES,
  type Answers,
  type AnswerValue,
  type FieldErrors,
} from '@/lib/portal/types';

import { asSubmitted, sameAnswer, sameAnswers } from '../../_components/answers';
import { postFile, postLatest, postSave, postSubmit } from './api';
import {
  dropBackup,
  readBackup,
  saveRequest,
  writeBackup,
  type Backup,
  type Sent,
  type Snapshot,
} from './backup';
import { mergeAnswers } from './merge';
import type {
  FormCycle,
  LatestResponse,
  MyApplication,
  SaveResponse,
  SubmitResponse,
} from './protocol';

/** Why saving has stopped until the person, or the club, does something. */
export type Block =
  | 'signedOut'
  /** Signed in, but as someone else. */
  | 'account'
  /** The server said so, together with what it has. */
  | 'closed'
  /** The application or the cycle is gone. */
  | 'missing';

export type Submission = { submittedAt: string; answers: Answers };

export type Clash = {
  key: string;
  mine: AnswerValue | undefined;
  theirs: AnswerValue | undefined;
};

export type Upload = {
  name: string;
  /** 0 to 1 while sending; null when it failed. */
  progress: number | null;
  error: string | null;
};

export type DraftState = {
  answers: Answers;
  /** The server may not have exactly these answers. */
  isUnsaved: boolean;
  /** `checking` until the server has confirmed what it has. */
  saving: 'checking' | 'idle' | 'waiting' | 'sending' | 'retrying';
  block: Block | null;
  /** Questions changed here and somewhere else; saving waits for a decision. */
  clashes: Clash[] | null;
  /** Edits from another tab or device were brought in without a clash. */
  mergedIn: boolean;
  /** Problems that saving found. */
  serverErrors: FieldErrors;
  /**
   * The questions changed after this page loaded. It can't show the new ones,
   * so the server refuses its answers. It waits for a reload.
   */
  formChanged: boolean;
  files: Record<string, FileInfo>;
  uploads: Record<string, Upload>;
  /** What officers have, as of the newest version this page has heard of. */
  submission: Submission | null;
  submitting: boolean;
};

/** Everything but `submitted` and `unreachable` means that these answers weren't. */
export type SubmitOutcome =
  | 'submitted'
  | 'invalid'
  | 'uploading'
  | 'unreachable'
  /** Because of something the page shows. */
  | 'blocked'
  | 'formChanged'
  /** Changed somewhere else too. Joined now, but nobody has checked the result. */
  | 'merged'
  | 'clash';

export type DraftSource = {
  cycle: FormCycle;
  account: string;
  formId: string;
  application: MyApplication;
  /** When the server made this copy. */
  loadedAt: string;
};

const DEBOUNCE_MS = 900;
/** Someone who types without a pause still gets saved this often. */
const MAX_WAIT_MS = 6_000;
const RETRY_MS = [2_000, 4_000, 8_000, 16_000, 30_000];
const MAX_TIMER_MS = 2 ** 31 - 1;
const MAX_PENDING = 8;

/** For failures that say it is the wrong account or none at all. */
const UPLOAD_NEEDS_SIGN_IN =
  'This file wasn’t uploaded. Sign in again, then choose it again.';

/**
 * The application while it is being filled in: autosave, uploads and submit.
 *
 * What it knows about the server is one version and its answers: `base`. Every
 * reply is news about some version, and `learn` is the only place that takes it
 * in. A write that got no reply is `pending`: it may still arrive, until the
 * server is too many versions further. Until then the page isn't saved, whatever
 * it shows, and saving again settles it either way.
 *
 * Nothing typed is ever dropped. When it can't be saved it stays on the page,
 * and a copy waits in this tab's session storage in case the page has to go
 * away, such as to sign in again.
 *
 * It outlives the page component (see `draft-stores.ts`), so coming back to the
 * form finds what this browser already knew.
 */
export class DraftStore {
  readonly cycle: FormCycle;
  private readonly source: DraftSource;

  // What is on the page.
  private answers: Answers;
  private uploads: Record<string, Upload> = {};
  private mergedIn = false;
  private submitting = false;

  // What is known about the server.
  private base: Snapshot;
  /** A newer version that clashes with this page, until the person decides. */
  private theirs: Snapshot | null = null;
  private pending: Sent[] = [];
  private submission: Submission | null = null;
  /** The same, with answers to questions that this page doesn't have. */
  private submittedAnswers: Answers | null = null;
  /** The version `submission` is from. Can be past `base` when the form changed. */
  private heard = -1;
  private files: Record<string, FileInfo> = {};
  private block: Block | null = null;
  private formChanged = false;
  /** By question, for as long as its answer is the one that was refused. */
  private refused = new Map<
    string,
    { value: AnswerValue | undefined; message: string }
  >();

  // Requests. One at a time, except for the last save of a page that closes.
  private flights = new Map<Promise<unknown>, Sent | null>();
  private isVerified = false;
  private failures = 0;
  private retryAt = 0;
  private lastId = 0;
  private dirtySince: number | null = null;
  /** Goes up when edits from somewhere else change what is on the page. */
  private outsideEdits = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private deadlineTimers: ReturnType<typeof setTimeout>[] = [];
  private uploadCancels = new Map<string, () => void>();

  private listeners = new Set<() => void>();
  /**
   * Until `start` has read it, the copy in session storage is somebody's work
   * that this store knows nothing about, and must leave alone.
   */
  private hasStarted = false;
  private stopWatching: (() => void) | null = null;
  /** The page is going away on purpose, so the browser needn't ask. */
  private leaving = false;
  /** Over: it saves nothing and writes nothing from here on. */
  private retired = false;
  private saving: DraftState['saving'] = 'checking';
  private state: DraftState;

  constructor(source: DraftSource) {
    const { application } = source;
    this.source = source;
    this.cycle = source.cycle;
    this.answers = this.clean(application.answers);
    this.base = { version: application.version, answers: this.answers };
    this.hearSubmission(application);
    this.state = this.toState();
  }

  // ─── Reading ──────────────────────────────────────────────────────────────

  getState = (): DraftState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private toState(): DraftState {
    return {
      answers: this.answers,
      // Behind only when a newer version has questions that this page doesn't.
      isUnsaved: this.isUnsaved() || this.heard > this.base.version,
      saving: this.saving,
      block: this.block,
      clashes: this.clashes(),
      mergedIn: this.mergedIn,
      serverErrors: this.errors(),
      formChanged: this.formChanged,
      files: this.files,
      uploads: this.uploads,
      submission: this.submission,
      submitting: this.submitting,
    };
  }

  private publish(): void {
    this.state = this.toState();
    for (const listener of this.listeners) listener();
  }

  /**
   * As the server stores a draft: only what this form can show. A choice an
   * officer has since removed would otherwise block submitting with nothing on
   * screen to clear.
   */
  private clean(answers: Answers): Answers {
    return validateAnswers(this.cycle.sections, answers, 'draft').answers;
  }

  private isUnsaved(): boolean {
    return (
      this.theirs !== null ||
      this.pending.length > 0 ||
      !sameAnswers(this.answers, this.base.answers)
    );
  }

  /** Not when all that is missing is what the server would cut off again. */
  private needsSaving(): boolean {
    return (
      this.pending.length > 0 ||
      !sameAnswers(this.clean(this.answers), this.base.answers)
    );
  }

  private canSave(): boolean {
    return (
      !this.retired && !this.block && !this.formChanged && this.theirs === null
    );
  }

  private clashes(): Clash[] | null {
    const { theirs, answers } = this;
    // There is nothing to decide once nothing can be saved.
    if (!theirs || this.block === 'closed') return null;
    return mergeAnswers(
      this.base.answers,
      answers,
      theirs.answers,
    ).clashes.map((key) => ({
      key,
      mine: answers[key],
      theirs: theirs.answers[key],
    }));
  }

  private errors(): FieldErrors {
    // Text that is too long is cut, which the page can tell by itself.
    const { errors } = validateAnswers(
      this.cycle.sections,
      this.answers,
      'draft',
    );
    for (const [key, { value, message }] of this.refused) {
      if (sameAnswer(this.answers[key], value)) errors[key] = message;
    }
    return errors;
  }

  private isUploading(): boolean {
    return Object.values(this.uploads).some(
      (upload) => upload.progress !== null,
    );
  }

  // ─── The page's life ──────────────────────────────────────────────────────

  /** Whether it has taken over what an earlier page left in this tab. */
  get isStarted(): boolean {
    return this.hasStarted;
  }

  /**
   * Whether a newly loaded page has questions this one can't show. A submit is
   * seen through first: its answer says that the questions have changed.
   */
  isOutdatedBy(source: DraftSource): boolean {
    return !this.submitting && this.hasNewerForm(source);
  }

  private hasNewerForm({ formId, loadedAt }: DraftSource): boolean {
    return (
      formId !== this.source.formId &&
      Date.parse(loadedAt) > Date.parse(this.source.loadedAt)
    );
  }

  /**
   * Takes in the copy from a newly loaded page, which can be an old one. React
   * can also render the first page twice, so this may come before `start`.
   */
  receive(source: DraftSource): void {
    // Until `start` has asked.
    this.isVerified = false;
    const isNewer = this.hasNewerForm(source);
    if (isNewer) this.formChanged = true;
    if (isNewer || source.formId === this.source.formId) {
      this.learn(source.application);
    }
    this.plan();
  }

  /** Call from an effect. Returns the cleanup. The store goes on without a page. */
  start(): () => void {
    this.leaving = false;
    if (!this.hasStarted) {
      this.restore();
      this.hasStarted = true;
      this.stopWatching = this.watch();
    }
    void this.check();
    return () => {
      this.backUp();
      void this.flush();
    };
  }

  private watch(): () => void {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') this.saveOnTheWayOut();
    };
    const onPageHide = () => this.saveOnTheWayOut();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void this.check();
    };
    const onReturn = () => {
      // They may have signed in again in another tab, or be back online.
      const isStuck = this.block !== null && this.block !== 'missing';
      if (isStuck || this.formChanged || this.failures > 0) void this.retry();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (this.leaving) return;
      const isTooLate = this.block === 'closed' || this.block === 'missing';
      // A submit can still be waiting for its turn, with everything saved.
      if (
        (this.isUnsaved() && !isTooLate) ||
        this.submitting ||
        this.isUploading()
      ) {
        event.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }

  /**
   * Saves just before applications close, then asks the server whether they
   * did. This page's date can be out of date, so it never decides by itself.
   */
  private watchDeadline(closesIn: number | null): void {
    for (const timer of this.deadlineTimers) clearTimeout(timer);
    this.deadlineTimers = [];
    if (closesIn === null || closesIn <= 0 || closesIn > MAX_TIMER_MS) return;
    this.deadlineTimers = [
      setTimeout(() => void this.flush(), Math.max(0, closesIn - 4_000)),
      setTimeout(() => void this.retry(), closesIn + 500),
    ];
  }

  private toBackup(): Backup {
    return {
      account: this.source.account,
      application: this.source.application.id,
      formId: this.source.formId,
      answers: this.answers,
      base: this.base,
      pending: this.pending,
    };
  }

  /** Keeps a copy of what the server may not have, or no copy at all. */
  private backUp(): void {
    if (this.retired || !this.hasStarted) return;
    if (this.isUnsaved()) writeBackup(this.toBackup());
    else dropBackup(this.source.application.id);
  }

  /** Goes on where an earlier page in this tab had to stop. */
  private restore(): void {
    const backup = readBackup(this.source.application.id);
    if (!backup || backup.account !== this.source.account) return;
    const loaded = this.base;
    const { answers: mine, errors } = validateAnswers(
      this.cycle.sections,
      backup.answers,
      'draft',
    );
    // Text that is too long is theirs to shorten.
    for (const key of Object.keys(errors)) {
      const whole = backup.answers[key];
      if (whole !== undefined) mine[key] = whole;
    }
    this.answers = mine;
    this.base = { ...backup.base, answers: this.clean(backup.base.answers) };
    if (loaded.version === backup.base.version) {
      // That page may have had other questions, and left out what it couldn't show.
      const { answers } = mergeAnswers(
        this.base.answers,
        this.answers,
        loaded.answers,
      );
      this.answers = answers;
      this.base = loaded;
    }
    this.pending = backup.pending.map((sent) => ({
      ...sent,
      answers: this.clean(sent.answers),
    }));
    this.lastId = Math.max(0, ...this.pending.map(({ id }) => id));
    this.learnAnswers(loaded);
  }

  /** No time to wait for what is in flight: what was typed since goes out now. */
  private saveOnTheWayOut(): void {
    if (this.canSave() && this.needsSaving()) {
      const last = this.pending.at(-1);
      const isOnItsWay =
        last &&
        [...this.flights.values()].includes(last) &&
        sameAnswers(last.answers, this.clean(this.answers));
      if (!isOnItsWay) void this.save();
    }
    this.backUp();
  }

  /** For links that must leave the page, such as signing in again. */
  leave(): void {
    this.backUp();
    this.leaving = true;
  }

  stay(): void {
    this.leaving = false;
  }

  /** Saves everything, for signing out. False when something still isn't. */
  finish = async (): Promise<boolean> => {
    // More than once, as one save can bring news that calls for another.
    for (let tries = 0; tries < 3 && this.isUnsaved(); tries += 1) {
      await this.flush();
      if (!this.canSave() || this.failures > 0) break;
    }
    return !this.isUnsaved() && !this.isUploading();
  };

  /** Stops for good. The backup is left for whoever comes next. */
  retire(): void {
    if (this.retired) return;
    this.backUp();
    this.retired = true;
    this.stopWatching?.();
    clearTimeout(this.timer);
    this.watchDeadline(null);
    for (const cancel of this.uploadCancels.values()) cancel();
    this.uploadCancels.clear();
  }

  // ─── Editing ──────────────────────────────────────────────────────────────

  set = (key: string, value: AnswerValue): void => {
    this.answers = { ...this.answers, [key]: value };
    // Such as when they typed the same answer as on the other side.
    if (this.clashes()?.length === 0) this.resolveClashes({});
    else this.plan();
  };

  /** Goes back to what was last submitted. */
  discardChanges = (): void => {
    if (!this.submission) return;
    this.answers = this.submission.answers;
    this.refused.clear();
    this.plan();
    this.backUp();
    void this.flush();
  };

  dismissMerged = (): void => {
    this.mergedIn = false;
    this.publish();
  };

  // ─── Requests ─────────────────────────────────────────────────────────────

  /** Decides what happens next. Call it after anything has changed. */
  private plan(): void {
    if (this.retired) return;
    clearTimeout(this.timer);
    const now = Date.now();
    if (this.flights.size > 0) {
      const isSaving = [...this.flights.values()].some((sent) => sent);
      this.saving = isSaving ? 'sending' : 'checking';
    } else if (this.failures > 0) {
      this.saving = 'retrying';
      this.timer = setTimeout(
        () => void this.retry(),
        Math.max(0, this.retryAt - now),
      );
    } else if (this.canSave() && this.needsSaving()) {
      this.saving = 'waiting';
      this.dirtySince ??= now;
      const wait = Math.min(DEBOUNCE_MS, this.dirtySince + MAX_WAIT_MS - now);
      this.timer = setTimeout(() => void this.flush(), Math.max(0, wait));
    } else {
      this.dirtySince = null;
      this.saving = this.isVerified ? 'idle' : 'checking';
    }
    // While saving goes well, a copy is only needed when the page goes away.
    const isGoingWell =
      this.canSave() && this.needsSaving() && this.failures === 0;
    if (!isGoingWell) this.backUp();
    this.publish();
  }

  /**
   * Runs `task` when nothing is in flight. What came before can change
   * everything, so `task` decides what to send when its turn comes. Null when
   * this store has been retired.
   */
  private async inTurn<T>(task: () => Promise<T>): Promise<T | null> {
    while (this.flights.size > 0) await Promise.all(this.flights.keys());
    return this.retired ? null : task();
  }

  /** Null when there was no answer, so whatever was sent may still arrive. */
  private fly<Reply, Result>(
    request: Promise<Reply>,
    sent: Sent | null,
    hear: (reply: Reply) => Result,
  ): Promise<Result | null> {
    const flight: Promise<Result | null> = request
      .catch(() => null)
      .then((reply) => {
        this.flights.delete(flight);
        if (this.retired) return null;
        let result: Result | null = null;
        if (reply === null) {
          const delay = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)];
          this.failures += 1;
          this.retryAt = Date.now() + (delay ?? 0);
        } else {
          this.failures = 0;
          this.isVerified = true;
          result = hear(reply);
        }
        this.plan();
        return result;
      });
    this.flights.set(flight, sent);
    this.plan();
    return flight;
  }

  /** Saves now if there is anything to save, after what is already on its way. */
  flush = async (): Promise<void> => {
    await this.inTurn(async () => {
      if (!this.canSave()) return;
      if (this.needsSaving()) await this.save();
      else if (this.failures > 0) await this.ask();
    });
  };

  /** Tries again now, also when the person may have signed back in. */
  retry = async (): Promise<void> => {
    await this.inTurn(async () => {
      const canTry = this.theirs === null && !this.formChanged;
      if (canTry && this.needsSaving()) await this.save();
      else await this.ask();
    });
  };

  private async check(): Promise<void> {
    await this.inTurn(() => this.ask());
  }

  /** Asks the server what it has. */
  private ask(): Promise<unknown> {
    const { account } = this.source;
    return this.fly(postLatest({ account }), null, (reply) => {
      this.hear(reply);
    });
  }

  /** Remembers a write until it is answered, which may be never. */
  private remember(answers: Answers, isSubmit: boolean): Sent {
    this.lastId += 1;
    const sent: Sent = {
      id: this.lastId,
      isSubmit,
      version: this.base.version,
      answers: this.clean(answers),
      after: isSubmit ? null : (this.pending.at(-1)?.id ?? null),
    };
    this.pending = [...this.pending, sent].slice(-MAX_PENDING);
    this.dirtySince = null;
    return sent;
  }

  private save(): Promise<unknown> {
    const inFlight = [...this.flights.values()];
    // One that officers already have writes nothing, so nothing can follow it.
    const isSubmitting = this.pending.some(
      (sent) =>
        sent.isSubmit &&
        inFlight.includes(sent) &&
        !this.isSubmitted(sent.answers),
    );
    const request = saveRequest(this.toBackup(), isSubmitting);
    const sent = this.remember(this.answers, false);
    return this.fly(
      postSave({ ...request, answers: sent.answers }),
      sent,
      (reply) => {
        if (!reply.ok) {
          this.hear(reply, sent);
          return;
        }
        const stored = { ...sent.answers };
        for (const [key, message] of Object.entries(reply.errors)) {
          if (!this.isFile(key)) continue;
          // Its file is gone, so the server took the answer out.
          delete stored[key];
          this.refused.set(key, { value: undefined, message });
        }
        this.hear(reply, sent, stored);
      },
    );
  }

  private isFile(key: string): boolean {
    return this.cycle.sections.some((section) =>
      section.questions.some(
        (question) => question.key === key && question.type === 'file',
      ),
    );
  }

  // ─── What the server says ─────────────────────────────────────────────────

  /**
   * Every reply comes through here. `sent` is what it answers, and `stored` is
   * what the server made of it, when it was written.
   */
  private hear(
    reply: SaveResponse | SubmitResponse | LatestResponse,
    sent?: Sent,
    stored?: Answers,
  ): void {
    if (sent) this.pending = this.pending.filter(({ id }) => id !== sent.id);
    const reason = reply.ok ? null : reply.reason;
    if ('closesIn' in reply) {
      this.watchDeadline(reply.closesIn);
      this.formChanged =
        reason === 'formChanged' || reply.formId !== this.source.formId;
    }
    const isOver =
      reason === 'closed' || ('isOpen' in reply && !reply.isOpen);
    this.block =
      reason === 'signedOut' || reason === 'account' || reason === 'missing'
        ? reason
        : isOver
          ? 'closed'
          : null;

    const application = 'application' in reply ? reply.application : undefined;
    if (sent && stored && 'version' in reply) {
      const { version } = reply;
      this.learnAnswers({ version, answers: stored }, sent);
      // Otherwise officers still have what they had.
      if (!application) this.heard = Math.max(this.heard, version);
    }
    if (application && application.id !== this.source.application.id) {
      this.block = 'missing';
    } else if (application) {
      const isOwn = reply.ok && sent?.isSubmit;
      this.learn(application, isOwn ? sent : undefined);
    }
    // Nothing that is still on its way can be written now.
    if (this.block === 'closed') this.pending = [];
  }

  private learn(application: MyApplication, own?: Sent): void {
    this.hearSubmission(application);
    // They can hold answers to questions that this page would drop.
    if (this.formChanged) return;
    const { version, answers } = application;
    this.learnAnswers({ version, answers: this.clean(answers) }, own);
  }

  private hearSubmission(application: MyApplication): void {
    this.files = { ...this.files, ...application.files };
    if (application.version < this.heard) return;
    this.heard = application.version;
    this.submittedAnswers = application.submittedAnswers;
    this.submission =
      application.submittedAt && application.submittedAnswers
        ? {
            submittedAt: application.submittedAt,
            answers: this.clean(application.submittedAnswers),
          }
        : null;
  }

  /** Joins a newer version with what is on the page, and asks where both changed. */
  private learnAnswers(news: Snapshot, known?: Sent): void {
    if (news.version <= (this.theirs ?? this.base).version) return;
    // A write arrives as the version right after its own, or the one after that
    // when it follows another. Then it is too late.
    const lastChance = ({ version, after }: Sent) =>
      version + (after === null ? 1 : 2);
    // One of ours that got no answer comes back looking like someone else's
    // edit. A submit was also trimmed on the way.
    const own =
      known ??
      this.pending.find(
        (sent) =>
          news.version > sent.version &&
          news.version <= lastChance(sent) &&
          sameAnswers(
            sent.isSubmit
              ? asSubmitted(this.cycle.sections, sent.answers)
              : sent.answers,
            news.answers,
          ),
      );
    const wasUnsaved = this.isUnsaved();
    this.pending = this.pending.filter(
      (sent) => sent.id !== own?.id && lastChance(sent) > news.version,
    );

    const { answers, clashes } = mergeAnswers(
      own?.answers ?? this.base.answers,
      this.answers,
      news.answers,
    );
    if (!own && clashes.length > 0) {
      this.theirs = news;
      return;
    }
    const hasChanged = this.take(news, answers);
    if (own || !hasChanged) return;
    this.outsideEdits += 1;
    // Worth saying only to someone in the middle of their own edits.
    if (wasUnsaved) this.mergedIn = true;
  }

  /** Goes on from this version. Returns whether the page looks different now. */
  private take(news: Snapshot, answers: Answers): boolean {
    const hasChanged = !sameAnswers(this.answers, answers);
    this.base = news;
    this.theirs = null;
    this.answers = answers;
    return hasChanged;
  }

  /** The person has chosen an answer for each clash. */
  resolveClashes = (keep: Record<string, 'mine' | 'theirs'>): void => {
    const { theirs } = this;
    if (!theirs) return;
    const { answers, clashes } = mergeAnswers(
      this.base.answers,
      this.answers,
      theirs.answers,
    );
    for (const key of clashes) {
      if (keep[key] !== 'theirs') continue;
      const value = theirs.answers[key];
      if (value === undefined) delete answers[key];
      else answers[key] = value;
    }
    if (this.take(theirs, answers)) this.outsideEdits += 1;
    this.plan();
    void this.flush();
  };

  // ─── Files ────────────────────────────────────────────────────────────────

  upload = async (key: string, file: File): Promise<void> => {
    this.cancelUpload(key);
    const { name } = file;
    const refusal = refuseFile(file);
    if (refusal) {
      this.setUpload(key, { name, progress: null, error: refusal });
      return;
    }
    this.refused.delete(key);
    this.setUpload(key, { name, progress: 0, error: null });
    const { account } = this.source;
    const { reply, cancel } = postFile(
      { account, cycleId: this.cycle.id, questionKey: key, file },
      (progress) => this.setUpload(key, { name, progress, error: null }),
    );
    this.uploadCancels.set(key, cancel);
    const result = await reply;
    // Cancelled, or replaced by another file.
    if (this.uploadCancels.get(key) !== cancel) return;
    this.uploadCancels.delete(key);

    if (result.ok) {
      this.setUpload(key, null);
      this.files = { ...this.files, [result.file.id]: result.file };
      this.set(key, result.file.id);
      void this.flush();
      return;
    }
    const { status } = result;
    // A 409 is also how it says that there are too many files.
    const needsSignIn =
      status === 401 || (status === 409 && result.error === 'account');
    this.setUpload(key, {
      name,
      progress: null,
      error: needsSignIn ? UPLOAD_NEEDS_SIGN_IN : result.error,
    });
    // Saving won't work either, and the answer to this says why.
    if (needsSignIn || status === 403) void this.check();
  };

  cancelUpload = (key: string): void => {
    const cancel = this.uploadCancels.get(key);
    this.uploadCancels.delete(key);
    cancel?.();
    this.setUpload(key, null);
  };

  removeFile = (key: string): void => {
    this.cancelUpload(key);
    this.set(key, '');
    void this.flush();
  };

  private setUpload(key: string, upload: Upload | null): void {
    const uploads = { ...this.uploads };
    if (upload) uploads[key] = upload;
    else delete uploads[key];
    this.uploads = uploads;
    this.publish();
  }

  // ─── Submitting ───────────────────────────────────────────────────────────

  /**
   * Submits the answers that are on the page right now, whatever happens to
   * them while it waits, and never ones that came from somewhere else since.
   */
  submit = async (): Promise<SubmitOutcome> => {
    if (this.isUploading()) return 'uploading';
    const seen = this.answers;
    const edits = this.outsideEdits;
    this.submitting = true;
    this.publish();
    let outcome: SubmitOutcome | 'again' | null = 'again';
    // Again when all that was in the way is a save from this page.
    for (let tries = 0; outcome === 'again' && tries < 3; tries += 1) {
      outcome = await this.inTurn(() => this.sendSubmit(seen, edits));
    }
    this.submitting = false;
    this.publish();
    return outcome === 'again' || outcome === null ? 'unreachable' : outcome;
  };

  private async sendSubmit(
    seen: Answers,
    edits: number,
  ): Promise<SubmitOutcome | 'again'> {
    const refusal = this.whyNotSubmitted(seen, edits);
    if (refusal) return refusal;
    const { account, application, formId } = this.source;
    const sent = this.remember(seen, true);
    const outcome = await this.fly(
      postSubmit({
        account,
        application: application.id,
        formId,
        version: sent.version,
        answers: sent.answers,
      }),
      sent,
      (reply): SubmitOutcome | 'again' => {
        this.hear(reply, sent);
        if (!reply.ok && reply.reason === 'invalid') {
          for (const [key, message] of Object.entries(reply.errors)) {
            this.refused.set(key, { value: seen[key], message });
          }
          return 'invalid';
        }
        if (reply.ok) {
          this.mergedIn = false;
          this.refused.clear();
        }
        // Refused, but an earlier one may have arrived after all.
        return reply.ok || this.isSubmitted(seen)
          ? 'submitted'
          : (this.whyNotSubmitted(seen, edits) ?? 'again');
      },
    );
    return outcome ?? 'unreachable';
  }

  private isSubmitted(answers: Answers): boolean {
    return (
      this.submittedAnswers !== null &&
      sameAnswers(
        asSubmitted(this.cycle.sections, answers),
        this.submittedAnswers,
      )
    );
  }

  private whyNotSubmitted(seen: Answers, edits: number): SubmitOutcome | null {
    if (this.block || this.formChanged) {
      // An earlier try may have arrived after all.
      if (this.isSubmitted(seen)) return 'submitted';
      return this.block ? 'blocked' : 'formChanged';
    }
    if (this.theirs) return 'clash';
    return this.outsideEdits === edits ? null : 'merged';
  }
}

/** The quick checks. The server also reads the file itself. */
function refuseFile(file: File): string | null {
  const name = file.name.toLowerCase();
  if (name.endsWith('.doc')) {
    return 'That is an older Word file. Save it as a PDF or .docx, then upload it.';
  }
  if (!name.endsWith('.pdf') && !name.endsWith('.docx')) {
    return 'Upload a PDF or a Word (.docx) file.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'That file is over 4 MB. Upload a smaller one.';
  }
  if (file.size === 0) return 'That file is empty. Choose another one.';
  return null;
}
