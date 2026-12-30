import type { FileInfo } from '@/lib/portal/data/shared';
import { validateAnswers } from '@/lib/portal/form/validate';
import {
  MAX_UPLOAD_BYTES,
  type Answers,
  type AnswerValue,
  type FieldErrors,
  type Question,
} from '@/lib/portal/types';

import {
  asSubmitted,
  hasUnsubmittedChanges,
  sameAnswer,
  sameAnswers,
} from '../../_components/answers';
import { postFile, postLatest, postSave, postSubmit } from './api';
import { dropBackup, readBackup, writeBackup } from './backup';
import { mergeAnswers } from './merge';
import type { FormCycle, MyApplication, WriteRequest } from './protocol';

/** Why saving has stopped until the person, or the club, does something. */
export type Block =
  | 'signedOut'
  /** Signed in, but as someone else. */
  | 'account'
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
  /** What the server has, as far as this page knows. */
  saved: Answers;
  /** `checking` until the server has confirmed what it has. */
  saving: 'checking' | 'idle' | 'waiting' | 'sending' | 'retrying';
  block: Block | null;
  /** Questions changed here and somewhere else; saving waits for a decision. */
  clashes: Clash[] | null;
  /** Edits from another tab or device were brought in without a clash. */
  mergedIn: boolean;
  /** Problems only the server could see. */
  serverErrors: FieldErrors;
  /**
   * The questions changed after this page loaded. It can't show the new ones,
   * so saving from here could erase answers to them. It waits for a reload.
   */
  formChanged: boolean;
  files: Record<string, FileInfo>;
  uploads: Record<string, Upload>;
  submission: Submission | null;
  submitting: boolean;
};

export type SubmitOutcome =
  | 'submitted'
  | 'invalid'
  | 'uploading'
  | 'unreachable'
  /** The rest are not submitted either, because of something the page shows. */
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

type Joined = 'ours' | 'merged' | 'clash';

const DEBOUNCE_MS = 900;
/** Someone who types without a pause still gets saved this often. */
const MAX_WAIT_MS = 6_000;
const RETRY_MS = [2_000, 4_000, 8_000, 16_000, 30_000];
const MAX_TIMER_MS = 2 ** 31 - 1;

/** For failures that say it is the wrong account or none at all. */
const UPLOAD_NEEDS_SIGN_IN =
  'This file wasn’t uploaded. Sign in again, then choose it again.';

/**
 * The application while it is being filled in: autosave, uploads and submit.
 *
 * One request is in flight at a time. Nothing typed is ever dropped: when it
 * can't be saved it stays on the page, and a copy waits in this tab's session
 * storage in case the page has to go away, such as to sign in again.
 *
 * It outlives the page component (see `draft-stores.ts`), so coming back to the
 * form finds what this browser already knew.
 */
export class DraftStore {
  readonly cycle: FormCycle;
  private readonly account: string;
  private readonly application: string;
  private readonly formId: string;
  private readonly loadedAt: string;

  private state: DraftState;
  private listeners = new Set<() => void>();
  private version: number;
  /** Sent, with no word back: the server may or may not have them. */
  private unconfirmed: Answers[] = [];
  /** A submit had no answer, so ask whether it worked before saving over it. */
  private submitUnheard = false;
  private inFlight: Promise<unknown> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private deadlineTimers: ReturnType<typeof setTimeout>[] = [];
  private dirtySince: number | null = null;
  private failures = 0;
  private uploadCancels = new Map<string, () => void>();
  /** What both sides of a clash started from. */
  private clashBase: Answers = {};
  private hasRestored = false;
  /** The page is going away on purpose, so the browser needn't ask. */
  private leaving = false;
  /** Over: it saves nothing and writes nothing from here on. */
  private retired = false;

  constructor(source: DraftSource) {
    const { application } = source;
    this.cycle = source.cycle;
    this.account = source.account;
    this.application = application.id;
    this.formId = source.formId;
    this.loadedAt = source.loadedAt;
    this.version = application.version;
    const answers = this.clean(application.answers);
    this.state = {
      answers,
      saved: answers,
      saving: 'checking',
      block: null,
      clashes: null,
      mergedIn: false,
      serverErrors: {},
      formChanged: false,
      files: application.files,
      uploads: {},
      submission: this.submissionOf(application),
      submitting: false,
    };
  }

  // ─── Reading ──────────────────────────────────────────────────────────────

  getState = (): DraftState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(patch: Partial<DraftState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /**
   * Only what this form can show. A choice an officer has since removed would
   * otherwise block submitting with nothing on screen to clear.
   */
  private clean(answers: Answers): Answers {
    return validateAnswers(this.cycle.sections, answers, 'draft').answers;
  }

  private submissionOf(application: MyApplication): Submission | null {
    return application.submittedAt && application.submittedAnswers
      ? {
          submittedAt: application.submittedAt,
          answers: this.clean(application.submittedAnswers),
        }
      : null;
  }

  private isDirty(): boolean {
    return hasUnsavedAnswers(this.state);
  }

  private isUploading(): boolean {
    return Object.values(this.state.uploads).some(
      (upload) => upload.progress !== null,
    );
  }

  // ─── The page's life ──────────────────────────────────────────────────────

  /** Whether a newly loaded page has questions this one can't show. */
  isOutdatedBy({ formId, loadedAt }: DraftSource): boolean {
    return (
      formId !== this.formId && Date.parse(loadedAt) > Date.parse(this.loadedAt)
    );
  }

  /** Takes a newer copy from a newly loaded page. An older one is ignored. */
  receive({ formId, application }: DraftSource): void {
    if (formId !== this.formId || application.version <= this.version) return;
    if (this.inFlight || !this.canSave()) return;
    this.adopt(application);
  }

  /** Call from an effect. Returns the cleanup. */
  start(): () => void {
    this.leaving = false;
    if (!this.hasRestored) {
      this.hasRestored = true;
      this.restore();
    }
    const leavePage = () => {
      this.backUp();
      void this.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') leavePage();
    };
    const onReturn = () => {
      // They may have signed in again in another tab, or be back online.
      const { block, saving } = this.state;
      if (block === 'signedOut' || block === 'account' || saving === 'retrying') {
        void this.retry();
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void this.check();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (this.leaving) return;
      const { block } = this.state;
      const isTooLate = block === 'closed' || block === 'missing';
      if ((this.isDirty() && !isTooLate) || this.isUploading()) {
        event.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', leavePage);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    window.addEventListener('beforeunload', onBeforeUnload);
    void this.check();

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', leavePage);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      window.removeEventListener('beforeunload', onBeforeUnload);
      leavePage();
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

  /** Keeps a copy of what the server may not have, or no copy at all. */
  private backUp(): void {
    if (this.retired) return;
    const { answers, saved, clashes } = this.state;
    if (!this.isDirty() && this.unconfirmed.length === 0) {
      dropBackup(this.application);
      return;
    }
    writeBackup(this.application, {
      answers,
      base: clashes ? this.clashBase : saved,
      unconfirmed: this.unconfirmed,
    });
  }

  /** Brings back what an earlier page in this tab couldn't save. */
  private restore(): void {
    const backup = readBackup(this.application);
    if (!backup) return;
    const mine = this.clean(backup.answers);
    // That page also sent this copy on its way out, and it may still arrive.
    this.unconfirmed = [
      ...backup.unconfirmed.map((sent) => this.clean(sent)),
      mine,
    ];
    this.join(this.clean(backup.base), mine, {
      answers: this.state.saved,
      version: this.version,
    });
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
    await this.flush();
    // The first one may only have asked what the server has.
    if (this.isDirty() && this.state.saving !== 'retrying') await this.flush();
    return !this.isDirty() && !this.isUploading();
  };

  /** Stops for good. The backup is left for whoever comes next. */
  retire(): void {
    if (this.retired) return;
    this.backUp();
    this.retired = true;
    this.leaving = true;
    clearTimeout(this.timer);
    this.watchDeadline(null);
    for (const cancel of this.uploadCancels.values()) cancel();
    this.uploadCancels.clear();
  }

  // ─── Editing and saving ───────────────────────────────────────────────────

  set = (key: string, value: AnswerValue): void => {
    this.update({
      answers: { ...this.state.answers, [key]: value },
      serverErrors: without(this.state.serverErrors, key),
    });
    // Such as an upload that finished behind the question about a clash.
    if (this.state.clashes && this.updateClashes() === 0) {
      this.resolveClashes({});
    }
    this.schedule();
  };

  /** Goes back to what was last submitted. */
  discardChanges = (): void => {
    const { submission } = this.state;
    if (!submission) return;
    this.update({ answers: submission.answers, serverErrors: {} });
    this.backUp();
    void this.flush();
  };

  dismissMerged = (): void => this.update({ mergedIn: false });

  private canSave(): boolean {
    return !this.retired && !this.state.block && !this.mustWait();
  }

  /** Saves soon, or right away when they have been typing for a while. */
  private schedule(): void {
    if (!this.canSave() || this.state.saving === 'retrying') {
      this.backUp();
      return;
    }
    if (this.inFlight) return;
    if (!this.isDirty()) {
      this.settle();
      return;
    }
    this.update({ saving: 'waiting' });
    const now = Date.now();
    this.dirtySince ??= now;
    const wait = Math.min(DEBOUNCE_MS, this.dirtySince + MAX_WAIT_MS - now);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), Math.max(0, wait));
  }

  /** Everything here is on the server. */
  private settle(): void {
    clearTimeout(this.timer);
    this.dirtySince = null;
    dropBackup(this.application);
    // Only the check itself can tell that it is done.
    if (this.state.saving !== 'checking') this.update({ saving: 'idle' });
  }

  /**
   * Runs a request when no other is in flight. The one before it can change
   * everything, so `task` decides what to send when its turn comes. It must not
   * throw. Null when this store has been retired.
   */
  private async run<T>(task: () => Promise<T>): Promise<T | null> {
    while (this.inFlight) await this.inFlight;
    if (this.retired) return null;
    clearTimeout(this.timer);
    const request = task();
    this.inFlight = request;
    const result = await request;
    this.inFlight = null;
    // More may have been typed while that was on its way.
    this.schedule();
    return result;
  }

  /** Saves now if there is anything to save, after any save already on its way. */
  flush = async (): Promise<void> => {
    await this.run(async () => {
      const { saving } = this.state;
      // With nothing to save, what was sent last may have arrived all the same.
      const isUnsure = saving === 'retrying' || saving === 'checking';
      if (this.canSave() && (this.isDirty() || isUnsure)) await this.sync();
    });
  };

  /** Tries again now, also when the person may have signed back in. */
  retry = async (): Promise<void> => {
    await this.run(() => this.sync());
  };

  /** Asks the server what it has, and takes that in. */
  private async check(): Promise<void> {
    await this.run(async () => {
      if (!this.mustWait()) await this.sendCheck();
    });
  }

  /** Sending anything now could write over what someone else saved. */
  private mustWait(): boolean {
    return this.state.clashes !== null || this.state.formChanged;
  }

  private async sync(): Promise<void> {
    if (this.mustWait()) return;
    if (this.isDirty() && !this.submitUnheard) await this.sendSave();
    else await this.sendCheck();
  }

  private writeRequest(answers: Answers): WriteRequest {
    // Kept until there is an answer, which may never come.
    this.unconfirmed = [...this.unconfirmed.slice(-4), answers];
    return {
      account: this.account,
      application: this.application,
      version: this.version,
      answers,
    };
  }

  private async sendCheck(): Promise<void> {
    this.update({ saving: 'checking' });
    let result;
    try {
      result = await postLatest({ account: this.account });
    } catch {
      this.fail();
      return;
    }

    this.failures = 0;
    this.submitUnheard = false;
    this.noticeForm(result.formId);
    if (!result.ok) {
      this.stop(result.reason);
      return;
    }
    if (result.application.id !== this.application) {
      this.stop('missing');
      return;
    }
    this.watchDeadline(result.closesIn);
    this.update({ saving: 'idle', block: result.isOpen ? null : 'closed' });
    if (this.state.formChanged) return;
    // Worth saying only to someone in the middle of their own edits.
    const isNews = this.isDirty() && result.application.version > this.version;
    if (this.adopt(result.application) === 'merged' && isNews) {
      this.update({ mergedIn: true });
    }
  }

  private async sendSave(): Promise<void> {
    const sent = this.state.answers;
    this.dirtySince = null;
    this.update({ saving: 'sending' });
    let result;
    try {
      result = await postSave(this.writeRequest(sent));
    } catch {
      this.fail();
      return;
    }

    this.failures = 0;
    this.noticeForm(result.formId);
    if (!result.ok) {
      if (result.reason === 'conflict') this.handleConflict(result.application);
      else this.stop(result.reason);
      return;
    }
    this.version = result.version;
    this.unconfirmed = [];
    this.update({
      saved: this.dropLostFiles(sent, result.errors),
      saving: 'idle',
      block: null,
      serverErrors: result.errors,
    });
  }

  /** The server took an answer out because its file is gone, so this page does too. */
  private dropLostFiles(sent: Answers, errors: FieldErrors): Answers {
    const lost = Object.keys(errors).filter(
      (key) => this.question(key)?.type === 'file',
    );
    if (lost.length === 0) return sent;
    const answers = { ...this.state.answers };
    const saved = { ...sent };
    for (const key of lost) {
      if (answers[key] === sent[key]) delete answers[key];
      delete saved[key];
    }
    this.update({ answers });
    return saved;
  }

  private question(key: string): Question | undefined {
    return this.cycle.sections
      .flatMap((section) => section.questions)
      .find((question) => question.key === key);
  }

  private fail(): void {
    if (this.retired) return;
    const delay = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)];
    this.failures += 1;
    this.update({ saving: 'retrying' });
    this.backUp();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.retry(), delay);
  }

  private stop(block: Block): void {
    this.update({ saving: 'idle', block });
    this.backUp();
  }

  private noticeForm(formId: string | undefined): void {
    if (formId && formId !== this.formId) this.update({ formChanged: true });
  }

  // ─── Changes from somewhere else ──────────────────────────────────────────

  /** A newer version was saved, by another tab or device or by this one unheard. */
  private handleConflict(application: MyApplication): Joined | 'formChanged' {
    this.update({ saving: 'idle', block: null });
    if (this.state.formChanged) {
      // Their answers may be to questions this page would drop.
      this.backUp();
      return 'formChanged';
    }
    const joined = this.adopt(application);
    if (joined === 'merged') this.update({ mergedIn: true });
    return joined;
  }

  private adopt(application: MyApplication): Joined {
    this.update({
      files: { ...this.state.files, ...application.files },
      submission: this.submissionOf(application),
    });
    return this.join(this.state.saved, this.state.answers, {
      answers: this.clean(application.answers),
      version: application.version,
    });
  }

  /**
   * Joins these edits with what the server has, and asks where both changed.
   * It is `ours` when what the server has came from this page.
   */
  private join(
    base: Answers,
    mine: Answers,
    theirs: { answers: Answers; version: number },
  ): Joined {
    this.version = theirs.version;
    // A save that worked but whose reply was lost comes back looking like
    // someone else's edit. A submit that did was also trimmed on the way.
    const ours = this.unconfirmed.find(
      (sent) =>
        sameAnswers(sent, theirs.answers) ||
        sameAnswers(asSubmitted(this.cycle.sections, sent), theirs.answers),
    );
    const { answers, clashes } = mergeAnswers(
      ours ?? base,
      mine,
      theirs.answers,
    );
    if (ours || clashes.length === 0) {
      this.update({ answers, saved: theirs.answers });
      return ours ? 'ours' : 'merged';
    }
    this.clashBase = base;
    this.update({ answers: mine, saved: theirs.answers });
    this.updateClashes();
    this.backUp();
    return 'clash';
  }

  /** Returns how many there are now. */
  private updateClashes(): number {
    const { answers, saved } = this.state;
    const { clashes } = mergeAnswers(this.clashBase, answers, saved);
    this.update({
      clashes: clashes.map((key) => ({
        key,
        mine: answers[key],
        theirs: saved[key],
      })),
    });
    return clashes.length;
  }

  /** The person has chosen an answer for each clash. */
  resolveClashes = (keep: Record<string, 'mine' | 'theirs'>): void => {
    if (!this.state.clashes) return;
    const { saved } = this.state;
    const { answers, clashes } = mergeAnswers(
      this.clashBase,
      this.state.answers,
      saved,
    );
    for (const key of clashes) {
      if (keep[key] !== 'theirs') continue;
      const theirs = saved[key];
      if (theirs === undefined) delete answers[key];
      else answers[key] = theirs;
    }
    this.update({ answers, clashes: null });
    this.schedule();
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
    this.update({ serverErrors: without(this.state.serverErrors, key) });
    this.setUpload(key, { name, progress: 0, error: null });
    const { reply, cancel } = postFile(
      { account: this.account, cycleId: this.cycle.id, questionKey: key, file },
      (progress) => this.setUpload(key, { name, progress, error: null }),
    );
    this.uploadCancels.set(key, cancel);
    const result = await reply;
    // Cancelled, or replaced by another file.
    if (this.uploadCancels.get(key) !== cancel) return;
    this.uploadCancels.delete(key);

    if (result.ok) {
      this.setUpload(key, null);
      this.update({
        files: { ...this.state.files, [result.file.id]: result.file },
      });
      this.set(key, result.file.id);
      void this.flush();
      return;
    }
    const block = blockFor(result);
    const needsSignIn = block === 'signedOut' || block === 'account';
    this.setUpload(key, {
      name,
      progress: null,
      error: needsSignIn ? UPLOAD_NEEDS_SIGN_IN : result.error,
    });
    if (block) this.stop(block);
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
    const uploads = { ...this.state.uploads };
    if (upload) uploads[key] = upload;
    else delete uploads[key];
    this.update({ uploads });
  }

  // ─── Submitting ───────────────────────────────────────────────────────────

  submit = async (): Promise<SubmitOutcome> => {
    if (this.isUploading()) return 'uploading';
    this.update({ submitting: true });
    let outcome = await this.run(() => this.sendSubmit());
    if (outcome === 'ours') outcome = await this.run(() => this.sendSubmit());
    this.update({ submitting: false });
    if (outcome === null) return 'blocked';
    // Twice in a row, so something else is going on. They can look and decide.
    return outcome === 'ours' ? 'merged' : outcome;
  };

  private whyNotSubmit(): SubmitOutcome | null {
    if (this.state.clashes) return 'clash';
    if (this.state.formChanged) return 'formChanged';
    return this.canSave() ? null : 'blocked';
  }

  private isSubmitted(): boolean {
    const { answers, submission } = this.state;
    return (
      submission !== null &&
      !hasUnsubmittedChanges(this.cycle.sections, answers, submission.answers)
    );
  }

  /** `ours` when a save from this page got in the way, so it's worth sending again. */
  private async sendSubmit(): Promise<SubmitOutcome | 'ours'> {
    const refusal = this.whyNotSubmit();
    if (refusal) return refusal;
    const sent = this.state.answers;
    let result;
    try {
      result = await postSubmit(this.writeRequest(sent));
    } catch {
      this.submitUnheard = true;
      this.fail();
      return 'unreachable';
    }

    this.failures = 0;
    this.submitUnheard = false;
    this.noticeForm(result.formId);
    if (result.ok) {
      const { application } = result;
      const accepted = this.clean(application.answers);
      this.version = application.version;
      this.unconfirmed = [];
      this.update({
        // They may have gone on typing, or added a file, since it was sent.
        answers: mergeAnswers(sent, this.state.answers, accepted).answers,
        saved: accepted,
        saving: 'idle',
        serverErrors: {},
        files: { ...this.state.files, ...application.files },
        submission: this.submissionOf(application),
        mergedIn: false,
      });
      return 'submitted';
    }
    switch (result.reason) {
      case 'invalid': {
        const { answers, formChanged } = this.state;
        const { errors } = result;
        this.unconfirmed = [];
        this.update({
          saving: 'idle',
          serverErrors: Object.fromEntries(
            Object.entries(errors).filter(([key]) =>
              sameAnswer(answers[key], sent[key]),
            ),
          ),
        });
        return formChanged ? 'formChanged' : 'invalid';
      }
      case 'conflict': {
        const joined = this.handleConflict(result.application);
        // An earlier submit arrived after all, and officers have these answers.
        return joined === 'ours' && this.isSubmitted() ? 'submitted' : joined;
      }
      default:
        this.stop(result.reason);
        return 'blocked';
    }
  }
}

/** Whether anything on the page isn't on the server yet. */
export function hasUnsavedAnswers({
  answers,
  saved,
}: Pick<DraftState, 'answers' | 'saved'>): boolean {
  return !sameAnswers(answers, saved);
}

/** Why a refused upload means that saving won't work either, if it does. */
function blockFor({
  status,
  error,
}: {
  status: number;
  error: string;
}): Block | null {
  if (status === 401) return 'signedOut';
  if (status === 403) return 'closed';
  // A 409 is also how it says that there are too many files.
  if (status === 409 && error === 'account') return 'account';
  return null;
}

function without(errors: FieldErrors, key: string): FieldErrors {
  if (!(key in errors)) return errors;
  const rest = { ...errors };
  delete rest[key];
  return rest;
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
