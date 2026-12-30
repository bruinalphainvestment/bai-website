/**
 * For tests of `DraftStore`: a server with the real rules and a made-up
 * database, and browser tabs whose requests can be slow, lost or unanswered.
 * Everything runs on fake timers.
 */
import { vi } from 'vitest';

import { cycleState } from '@/lib/portal/form/cycle-state';
import { validateAnswers } from '@/lib/portal/form/validate';
import type {
  MyApplication,
  SaveInput,
  SaveResult,
  SubmitResult,
} from '@/lib/portal/data/applications';
import type {
  Answers,
  Cycle,
  FieldErrors,
  FormSection,
  Question,
} from '@/lib/portal/types';

import { asSubmitted, sameAnswers } from '../../_components/answers';
import type { SignOutTask } from '../../_components/sign-out';
import { answerWrite, cycleNow, formIdOf, type WriteBody } from './answer-write';
import type { UploadReply } from './api';
import type { DraftSource, DraftStore } from './draft-store';

export const APPLICATION = 'application-1';
export const ACCOUNT = 'person-1';
/** What `api.ts` waits for an answer. */
const TIMEOUT_MS = 20_000;

export function question(
  key: string,
  type: Question['type'] = 'longText',
  more: Partial<Question> = {},
): Question {
  return {
    key,
    type,
    label: key,
    help: null,
    placeholder: null,
    required: false,
    options: [],
    allowOther: false,
    maxChoices: null,
    minWords: null,
    maxWords: null,
    scale: null,
    ...more,
  };
}

export function formOf(...questions: Question[]): FormSection[] {
  return [{ key: 'all', title: 'All', description: null, questions }];
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

type Version = {
  answers: Answers;
  submitted: Answers | null;
  /** The questions these were answers to. */
  submittedForm?: FormSection[];
  /** The page that wrote it. */
  writer: string;
  request?: RequestId;
};

type RequestId = {
  id: string;
  /** Submits from the same page that were still on their way when it was sent. */
  behind: string[];
};

/** Follows `saveDraft` and `submit` in lib/portal/data/applications.ts. */
export class FakeServer {
  isSignedIn = true;
  closesAt: number | null = null;
  /** Every version there has been, by number. */
  history: Version[] = [{ answers: {}, submitted: null, writer: 'nobody' }];
  /** Files that are gone. */
  lostFiles = new Set<string>();
  onWrite: (before: Version, after: Version, isSubmit: boolean) => void =
    () => {};
  /** Something that must never happen, for a test to throw when it looks. */
  failure: unknown = null;

  constructor(public sections: FormSection[]) {}

  get version(): number {
    return this.history.length - 1;
  }

  get now(): Version {
    return this.history[this.version]!;
  }

  get cycle(): Cycle {
    return {
      id: 'cycle-1',
      title: 'Winter 2027',
      opensAt: '2000-01-01T00:00:00.000Z',
      closesAt: this.closesAt && new Date(this.closesAt).toISOString(),
      sections: this.sections,
    } as unknown as Cycle;
  }

  get isOpen(): boolean {
    return cycleState(this.cycle, new Date()) === 'open';
  }

  read(): MyApplication {
    const { answers, submitted } = this.now;
    return copy({
      id: APPLICATION,
      cycleId: 'cycle-1',
      answers,
      version: this.version,
      savedAt: '2027-01-04T20:00:00.000Z',
      submittedAt: submitted && '2027-01-04T20:00:00.000Z',
      submittedAnswers: submitted,
      submittedForm: null,
      hasUnsubmittedChanges: false,
      releasedStage: null,
      releasedAt: null,
      files: {},
    });
  }

  /** What a page is rendered with. */
  source(): DraftSource {
    const { id, title, closesAt, sections } = this.cycle;
    return {
      cycle: {
        id,
        title,
        closesAt,
        sections,
        intro: null,
        confirmation: { heading: '', body: '' },
      } as DraftSource['cycle'],
      account: ACCOUNT,
      formId: formIdOf(sections),
      application: this.read(),
      loadedAt: new Date().toISOString(),
    };
  }

  async answer(
    path: string,
    body: unknown,
    writer: string,
    request: RequestId,
  ): Promise<unknown> {
    if (!this.isSignedIn) return { ok: false, reason: 'signedOut' };
    const { cycle } = this;
    const now = cycleNow(cycle);
    if (path === 'latest') {
      return copy({ ...now, ok: true, application: this.read() });
    }
    const reply = await answerWrite<SaveResult | SubmitResult>(
      cycle,
      this.read(),
      copy(body) as WriteBody,
      async (input) =>
        this.write(cycle, input, path === 'submit', { writer, request }),
      async () => this.read(),
    );
    if (path === 'submit' && !reply.ok && reply.reason === 'conflict') {
      const { version, answers } = body as WriteBody;
      const { submitted } = this.now;
      const isThere =
        submitted !== null &&
        sameAnswers(submitted, asSubmitted(cycle.sections, answers as Answers));
      const inTheWay = this.history[version + 1]?.request;
      if (!isThere && inTheWay?.behind.includes(request.id)) {
        throw new Error(`${writer} saved something in the way of its submit`);
      }
    }
    return copy({ ...now, ...reply });
  }

  /** Somebody else's write, straight into the database. */
  change(answers: Answers): void {
    const { now } = this;
    this.history.push({
      ...now,
      answers: { ...now.answers, ...answers },
      writer: 'somebody',
      request: undefined,
    });
  }

  private write(
    cycle: Cycle,
    { answers: input, version }: SaveInput,
    isSubmit: boolean,
    by: Pick<Version, 'writer' | 'request'>,
  ): SaveResult | SubmitResult {
    if (!this.isOpen) return { ok: false, reason: 'closed' };
    const { answers, errors } = this.check(cycle, input, isSubmit);
    const before = this.now;
    const isValid = !isSubmit || Object.keys(errors).length === 0;
    const isInDraft = sameAnswers(before.answers, answers);
    const isAnswered =
      isValid &&
      before.submitted !== null &&
      sameAnswers(before.submitted, answers);
    const isSubmitted = isAnswered && before.submittedForm === cycle.sections;
    if (version !== this.version) {
      if (!isInDraft || (isSubmit && !isAnswered)) {
        return { ok: false, reason: 'conflict', application: this.read() };
      }
    } else if (!isValid) {
      return { ok: false, reason: 'invalid', errors };
    } else if (!isSubmit || !isSubmitted || !isInDraft) {
      // Submitting what officers already have only brings the draft back to it.
      const isNew = isSubmit && !isSubmitted;
      this.history.push({
        ...by,
        answers,
        submitted: isNew ? answers : before.submitted,
        submittedForm: isNew ? cycle.sections : before.submittedForm,
      });
      this.onWrite(before, this.now, isNew);
    }
    return isSubmit
      ? { ok: true, application: this.read() }
      : { ok: true, version: this.version, savedAt: '', errors };
  }

  private check(cycle: Cycle, input: unknown, isSubmit: boolean) {
    const checked = validateAnswers(
      cycle.sections,
      input,
      isSubmit ? 'submit' : 'draft',
    );
    const answers = { ...checked.answers };
    const errors: FieldErrors = { ...checked.errors };
    for (const { key, type } of cycle.sections.flatMap((s) => s.questions)) {
      if (type !== 'file' || !this.lostFiles.has(String(answers[key]))) continue;
      delete answers[key];
      errors[key] = 'Upload this file again.';
    }
    return { answers, errors };
  }
}

export type Request = { path: string; body: WriteBody; page: string };
/** In milliseconds. Null when it never gets there. */
export type Fate = { arrivesIn: number | null; answeredIn: number | null };

export const PROMPT: Fate = { arrivesIn: 50, answeredIn: 50 };
export const OFFLINE: Fate = { arrivesIn: null, answeredIn: null };
export const UNHEARD: Fate = { arrivesIn: 50, answeredIn: null };

class FakeStorage {
  [key: string]: unknown;
  getItem(key: string): string | null {
    return (this[key] as string | undefined) ?? null;
  }
  setItem(key: string, value: string): void {
    this[key] = value;
  }
  removeItem(key: string): void {
    delete this[key];
  }
}

/** The code a page runs, with a memory of its own. */
type PageCode = Pick<
  typeof import('./draft-stores'),
  'draftStoreFor' | 'saveBackups'
> & { tasks: SignOutTask[] };

/** A browser tab, which can load one page of the form after another. */
export class FakeTab {
  server!: FakeServer;
  storage = new FakeStorage();
  /** Of the page in this tab, which lives on while they look at their status. */
  store: DraftStore | null = null;
  /** What the form was rendered with, each time this page showed it. */
  sources: DraftSource[] = [];
  /** The newest version the page on screen has had back. */
  heard = 0;
  page = '';
  requests: Request[] = [];
  fateOf: (request: Request) => Fate = () => PROMPT;
  uploads: UploadReply[] = [];

  private pages = 0;
  private window = new EventTarget();
  private document = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
  });
  private unmount: (() => void) | null = null;
  private submitsInFlight = new Set<string>();

  constructor(
    private name: string,
    private code: PageCode,
  ) {}

  /** A new tab in a new browser. */
  reset(server: FakeServer): void {
    if (this.store) this.crash();
    this.server = server;
    this.storage = new FakeStorage();
    this.requests = [];
    this.fateOf = () => PROMPT;
    this.uploads = [];
  }

  /** Runs `act` with this tab's window, document and storage. */
  use<T>(act: () => T): T {
    Object.assign(globalThis, {
      window: this.window,
      document: this.document,
      sessionStorage: this.storage,
    });
    return act();
  }

  /** Loads the form. */
  open(options?: { rendersTwice?: boolean }): DraftStore {
    this.pages += 1;
    this.page = `${this.name}${this.pages}`;
    this.heard = 0;
    this.sources = [];
    return this.visit(this.server.source(), options);
  }

  /**
   * Shows the form in the page that is there. After Back, that is with a source
   * from before. React can render twice before it shows anything.
   */
  visit(
    source: DraftSource,
    { rendersTwice = false }: { rendersTwice?: boolean } = {},
  ): DraftStore {
    this.sources.push(source);
    this.heard = Math.max(this.heard, source.application.version);
    const store = this.render(source);
    if (rendersTwice) this.render(source);
    this.store = store;
    this.unmount = this.use(() => store.start());
    return store;
  }

  /** Only the rendering. React may never show what comes of it. */
  render(source: DraftSource): DraftStore {
    return this.use(() => this.code.draftStoreFor(source));
  }

  get isShown(): boolean {
    return this.unmount !== null;
  }

  /** Goes to another page of the portal by a link. */
  goElsewhere(): void {
    const { unmount } = this;
    this.unmount = null;
    if (unmount) this.use(unmount);
  }

  /** False when it was cancelled. */
  dispatch(type: string, more: object = {}): boolean {
    const event = Object.assign(new Event(type, { cancelable: true }), more);
    return this.use(() => this.window.dispatchEvent(event));
  }

  /** Whether the browser would ask before it closes the page. */
  get warns(): boolean {
    return !this.dispatch('beforeunload');
  }

  /**
   * As `sign-out.ts` does it, from any page. False when something isn't saved,
   * and then nothing has happened.
   */
  async signOut(isForced = false): Promise<boolean> {
    if (!isForced) {
      const saves = [
        ...this.code.tasks.map(({ save }) => save),
        () => this.code.saveBackups(ACCOUNT),
      ];
      const saved = await Promise.all(saves.map((save) => this.use(save)));
      if (saved.includes(false)) return false;
    }
    this.server.isSignedIn = false;
    this.crash();
    this.storage = new FakeStorage();
    return true;
  }

  /** The person looks at another tab and comes back. */
  hide(): void {
    this.use(() => {
      this.document.visibilityState = 'hidden';
      this.document.dispatchEvent(new Event('visibilitychange'));
      this.document.visibilityState = 'visible';
      this.document.dispatchEvent(new Event('visibilitychange'));
    });
  }

  /** The page goes away, and what it stored in the tab stays. */
  leave(): void {
    this.dispatch('pagehide');
    this.crash();
  }

  /** The tab closes, and its storage goes too. */
  close(): void {
    this.leave();
    this.storage = new FakeStorage();
  }

  /** Nothing in the page runs any more. */
  crash(): void {
    const kept = { ...this.storage };
    // Forgets every store, as a new page would.
    this.use(() => this.code.tasks.forEach(({ clear }) => clear()));
    this.storage = Object.assign(new FakeStorage(), kept);
    this.submitsInFlight.clear();
    this.unmount = null;
    this.store = null;
    this.page = '';
  }

  get backup(): Answers | null {
    const text = this.storage.getItem(`bai-application-${APPLICATION}`);
    return text ? (JSON.parse(text) as { answers: Answers }).answers : null;
  }

  /** Stands in for `api.ts`. */
  post = (path: string, body: WriteBody): Promise<unknown> => {
    const { page, server } = this;
    const request = { path, body: copy(body), page };
    this.requests.push(request);
    const { arrivesIn, answeredIn } = this.fateOf(request);
    const id = `${page} ${this.requests.length}`;
    const behind = [...this.submitsInFlight];
    if (path === 'submit') this.submitsInFlight.add(id);
    const reply = new Promise((resolve, reject) => {
      const fail = () => reject(new Error('No answer'));
      if (arrivesIn === null) {
        setTimeout(fail, 100);
        return;
      }
      setTimeout(fail, answeredIn === null ? arrivesIn + 100 : TIMEOUT_MS);
      setTimeout(() => {
        void server
          .answer(path, request.body, page, { id, behind })
          .then((reply) => {
            if (answeredIn === null) return;
            setTimeout(() => {
              const { version, application } = reply as {
                version?: number;
                application?: MyApplication;
              };
              const isLate = arrivesIn + answeredIn >= TIMEOUT_MS;
              if (this.page === page && !isLate) {
                this.heard = Math.max(
                  this.heard,
                  application?.version ?? version ?? 0,
                );
              }
              resolve(reply);
            }, answeredIn);
          })
          .catch((error: unknown) => (server.failure ??= error));
      }, arrivesIn);
    });
    return reply.finally(() => this.submitsInFlight.delete(id));
  };
}

/** Two tabs have two copies of the code, as in a browser. */
export async function openTab(name: string): Promise<FakeTab> {
  vi.resetModules();
  const holder: { tab?: FakeTab } = {};
  const tab = () => holder.tab!;
  vi.doMock('./api', () => ({
    postSave: (body: WriteBody) => tab().post('save', body),
    postSubmit: (body: WriteBody) => tab().post('submit', body),
    postLatest: (body: WriteBody) => tab().post('latest', body),
    postFile: () => ({
      reply: Promise.resolve(tab().uploads.shift()),
      cancel: () => {},
    }),
  }));
  vi.doMock('./backup', async (original) => {
    const real = await original<typeof import('./backup')>();
    return {
      ...real,
      writeBackup: (...args: Parameters<typeof real.writeBackup>) =>
        tab().use(() => real.writeBackup(...args)),
      dropBackup: (...args: Parameters<typeof real.dropBackup>) =>
        tab().use(() => real.dropBackup(...args)),
      readBackup: (...args: Parameters<typeof real.readBackup>) =>
        tab().use(() => real.readBackup(...args)),
      readBackups: (...args: Parameters<typeof real.readBackups>) =>
        tab().use(() => real.readBackups(...args)),
    };
  });
  const tasks: SignOutTask[] = [];
  vi.doMock('../../_components/sign-out', () => ({
    onSignOut: (task: SignOutTask) => tasks.push(task),
  }));
  // It looks for a browser as it loads.
  Object.assign(globalThis, { window: new EventTarget() });
  const code = await import('./draft-stores');
  holder.tab = new FakeTab(name, { ...code, tasks });
  return holder.tab;
}
