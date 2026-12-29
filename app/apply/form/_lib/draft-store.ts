import type { FileInfo } from '@/lib/portal/data/shared';
import { validateAnswers } from '@/lib/portal/form/validate';
import {
  MAX_UPLOAD_BYTES,
  type Answers,
  type AnswerValue,
  type FieldErrors,
  type Question,
} from '@/lib/portal/types';

import { sameAnswers } from '../../_components/answers';
import { postFile, postSave, postSubmit } from './api';
import { mergeAnswers } from './merge';
import type { FormCycle, MyApplication } from './protocol';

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
  /** What the server has. */
  saved: Answers;
  saving: 'idle' | 'waiting' | 'sending' | 'retrying';
  block: Block | null;
  /** Questions changed here and somewhere else; saving waits for a decision. */
  clashes: Clash[] | null;
  /** Edits from another tab or device were brought in without a clash. */
  mergedIn: boolean;
  /** Problems only the server could see. */
  serverErrors: FieldErrors;
  /** The questions changed after this page loaded. */
  formChanged: boolean;
  files: Record<string, FileInfo>;
  uploads: Record<string, Upload>;
  submission: Submission | null;
  submitting: boolean;
};

export type SubmitOutcome =
  | 'submitted'
  | 'invalid'
  /** Stopped by a block or a clash, which the page already shows. */
  | 'interrupted'
  | 'uploading'
  | 'unreachable';

const DEBOUNCE_MS = 900;
/** Someone who types without a pause still gets saved this often. */
const MAX_WAIT_MS = 6_000;
const RETRY_MS = [2_000, 4_000, 8_000, 16_000, 30_000];
const MAX_TIMER_MS = 2 ** 31 - 1;

type Backup = {
  answers: Answers;
  base: Answers;
  /** Sent, with no word back: the server may or may not have them. */
  unconfirmed: Answers[];
};

/**
 * The application while it is being filled in: autosave, uploads and submit.
 *
 * One request is in flight at a time. Nothing typed is ever dropped: when it
 * can't be saved it stays on the page, and a copy waits in this tab's session
 * storage in case the page has to go away, such as to sign in again.
 */
export class DraftStore {
  private readonly backupKey: string;
  private state: DraftState;
  private listeners = new Set<() => void>();
  private version: number;
  private unconfirmed: Answers[] = [];
  private inFlight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private dirtySince: number | null = null;
  private failures = 0;
  private uploadCancels = new Map<string, () => void>();
  /** The page is going away on purpose, so the browser needn't ask. */
  private leaving = false;
  /** Everything but the clashes, joined and waiting for them to be settled. */
  private merged: Answers | null = null;

  constructor(
    private readonly cycle: FormCycle,
    private readonly account: string,
    private readonly formId: string,
    application: MyApplication,
  ) {
    const answers = this.clean(application.answers);
    this.backupKey = `bai-application-${application.id}`;
    this.version = application.version;
    this.state = {
      answers,
      saved: answers,
      saving: 'idle',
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
    return !sameAnswers(this.state.answers, this.state.saved);
  }

  private isUploading(): boolean {
    return Object.values(this.state.uploads).some(
      (upload) => upload.progress !== null,
    );
  }

  // ─── The page's life ──────────────────────────────────────────────────────

  /** Call from an effect. Returns the cleanup. */
  start(serverNow: string): () => void {
    this.restore();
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
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    window.addEventListener('beforeunload', onBeforeUnload);
    const deadlineTimers = this.watchDeadline(serverNow);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', leavePage);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      window.removeEventListener('beforeunload', onBeforeUnload);
      for (const timer of deadlineTimers) clearTimeout(timer);
      leavePage();
    };
  }

  /**
   * Saves just before applications close, then asks the server whether they
   * did. This page's date can be out of date, so it never decides by itself.
   */
  private watchDeadline(serverNow: string): ReturnType<typeof setTimeout>[] {
    if (!this.cycle.closesAt) return [];
    const left = Date.parse(this.cycle.closesAt) - Date.parse(serverNow);
    if (left <= 0 || left > MAX_TIMER_MS) return [];
    return [
      setTimeout(() => void this.flush(), Math.max(0, left - 4_000)),
      setTimeout(() => void this.send(), left + 500),
    ];
  }

  private backUp(): void {
    // During a clash the copy made when it began still knows both sides' start.
    if (!this.isDirty() || this.state.clashes) return;
    const { answers, saved } = this.state;
    const backup: Backup = {
      answers,
      base: saved,
      unconfirmed: this.unconfirmed,
    };
    try {
      sessionStorage.setItem(this.backupKey, JSON.stringify(backup));
    } catch {
      // Storage is full or off. The page itself still has everything.
    }
  }

  private dropBackup(): void {
    try {
      sessionStorage.removeItem(this.backupKey);
    } catch {
      // As above.
    }
  }

  /** Brings back what an earlier page in this tab couldn't save. */
  private restore(): void {
    let backup: Partial<Backup> | null = null;
    try {
      backup = JSON.parse(sessionStorage.getItem(this.backupKey) ?? 'null');
    } catch {
      return;
    }
    if (!backup?.answers || !backup.base) return;
    // That page also sent this copy on its way out, and it may still arrive.
    this.unconfirmed = [
      ...(backup.unconfirmed ?? []),
      this.clean(backup.answers),
    ];
    this.takeIn(this.clean(backup.base), this.clean(backup.answers), {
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

  // ─── Editing and saving ───────────────────────────────────────────────────

  set = (key: string, value: AnswerValue): void => {
    this.update({
      answers: { ...this.state.answers, [key]: value },
      serverErrors: without(this.state.serverErrors, key),
    });
    this.schedule();
  };

  /** Goes back to what was last submitted. */
  discardChanges = (): void => {
    const { submission } = this.state;
    if (!submission) return;
    this.update({ answers: submission.answers, serverErrors: {} });
    void this.flush();
  };

  dismissMerged = (): void => this.update({ mergedIn: false });

  private canSave(): boolean {
    return !this.state.block && !this.state.clashes && !this.state.submitting;
  }

  /** Saves soon, or right away when they have been typing for a while. */
  private schedule(): void {
    if (!this.canSave() || this.state.saving === 'retrying') return;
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
    this.dropBackup();
    this.update({ saving: 'idle' });
  }

  /** Saves now if there is anything to save, after any save already on its way. */
  flush = async (): Promise<void> => {
    clearTimeout(this.timer);
    if (this.inFlight) await this.inFlight;
    if (this.isDirty() && this.canSave()) await this.send();
  };

  /** Tries again now, also when the person may have signed back in. */
  retry = async (): Promise<void> => {
    clearTimeout(this.timer);
    const { block } = this.state;
    if (block === 'signedOut' || block === 'account') {
      this.update({ block: null });
    }
    await this.send();
  };

  private async send(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.canSave()) return;
    this.inFlight = this.sendOnce();
    await this.inFlight;
    this.inFlight = null;
    // More may have been typed while that was on its way.
    if (this.canSave()) this.schedule();
  }

  /** Never throws. */
  private async sendOnce(): Promise<void> {
    const { answers } = this.state;
    clearTimeout(this.timer);
    this.dirtySince = null;
    this.update({ saving: 'sending' });
    this.unconfirmed = [...this.unconfirmed.slice(-4), answers];

    let result;
    try {
      result = await postSave({
        account: this.account,
        version: this.version,
        answers,
      });
    } catch {
      this.fail();
      return;
    }

    this.failures = 0;
    this.noticeForm(result.formId);
    if (!result.ok) {
      this.stop(result);
      return;
    }
    this.version = result.version;
    this.unconfirmed = [];
    this.update({
      saved: this.dropLostFiles(answers, result.errors),
      saving: 'idle',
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
    const delay = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)];
    this.failures += 1;
    this.backUp();
    this.update({ saving: 'retrying' });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.retry(), delay);
  }

  private noticeForm(formId: string | undefined): void {
    if (formId && formId !== this.formId) this.update({ formChanged: true });
  }

  private stop(
    result:
      | { reason: Block }
      | { reason: 'conflict'; application: MyApplication },
  ): void {
    this.update({ saving: 'idle' });
    if (result.reason !== 'conflict') {
      this.backUp();
      this.update({ block: result.reason });
      return;
    }
    const { application } = result;
    this.update({
      files: { ...this.state.files, ...application.files },
      submission: this.submissionOf(application),
    });
    const wasOurs = this.takeIn(this.state.saved, this.state.answers, {
      answers: this.clean(application.answers),
      version: application.version,
    });
    if (!wasOurs && !this.state.clashes) this.update({ mergedIn: true });
  }

  /**
   * Joins these edits with what the server has, and asks where both changed.
   * True when what the server has came from this page.
   */
  private takeIn(
    base: Answers,
    mine: Answers,
    theirs: { answers: Answers; version: number },
  ): boolean {
    // A save that worked but whose reply was lost comes back looking like
    // someone else's edit.
    const wasOurs = this.unconfirmed.some((sent) =>
      sameAnswers(sent, theirs.answers),
    );
    const { answers, clashes } = mergeAnswers(
      wasOurs ? theirs.answers : base,
      mine,
      theirs.answers,
    );
    this.version = theirs.version;

    if (clashes.length > 0) {
      this.merged = answers;
      this.update({ answers: mine, saved: base });
      this.backUp();
      this.update({
        saved: theirs.answers,
        clashes: clashes.map((key) => ({
          key,
          mine: mine[key],
          theirs: theirs.answers[key],
        })),
      });
      return wasOurs;
    }
    this.update({ answers, saved: theirs.answers });
    this.schedule();
    return wasOurs;
  }

  /** The person has chosen an answer for each clash. */
  resolveClashes = (keep: Record<string, 'mine' | 'theirs'>): void => {
    const { clashes } = this.state;
    if (!clashes || !this.merged) return;
    const answers = { ...this.merged };
    for (const { key, theirs } of clashes) {
      if (keep[key] !== 'theirs') continue;
      if (theirs === undefined) delete answers[key];
      else answers[key] = theirs;
    }
    this.merged = null;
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
      { cycleId: this.cycle.id, questionKey: key, file },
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
    this.setUpload(key, { name, progress: null, error: result.error });
    if (result.status === 401) this.stop({ reason: 'signedOut' });
    if (result.status === 403) this.stop({ reason: 'closed' });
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
    clearTimeout(this.timer);
    if (this.inFlight) await this.inFlight;
    clearTimeout(this.timer);
    if (this.state.block === 'signedOut' || this.state.block === 'account') {
      this.update({ block: null });
    }
    if (!this.canSave()) return 'interrupted';

    this.update({ submitting: true });
    let result;
    try {
      result = await postSubmit({
        account: this.account,
        version: this.version,
        answers: this.state.answers,
      });
    } catch {
      this.update({ submitting: false });
      if (this.isDirty()) this.fail();
      return 'unreachable';
    }

    this.failures = 0;
    this.update({ submitting: false, saving: 'idle' });
    this.noticeForm(result.formId);
    if (result.ok) {
      const { application } = result;
      const accepted = this.clean(application.answers);
      this.version = application.version;
      this.unconfirmed = [];
      this.update({
        answers: accepted,
        saved: accepted,
        serverErrors: {},
        files: { ...this.state.files, ...application.files },
        submission: this.submissionOf(application),
        mergedIn: false,
      });
      this.settle();
      return 'submitted';
    }
    if (result.reason === 'invalid') {
      this.update({ serverErrors: result.errors });
      this.schedule();
      return 'invalid';
    }
    this.stop(result);
    return 'interrupted';
  };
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

/** Whether what officers see is behind what is on this page. */
export function hasUnsubmittedChanges(state: DraftState): boolean {
  return (
    state.submission !== null &&
    !sameAnswers(state.answers, state.submission.answers)
  );
}
