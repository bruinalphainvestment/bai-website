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

import { sameAnswers } from '../../_components/answers';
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
  /** The page that wrote it. */
  writer: string;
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

  async answer(path: string, body: unknown, writer: string): Promise<unknown> {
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
      async (input) => this.write(cycle, input, path === 'submit', writer),
      async () => this.read(),
    );
    return copy({ ...now, ...reply });
  }

  /** Somebody else's write, straight into the database. */
  change(answers: Answers): void {
    this.push({ ...this.now, answers: { ...this.now.answers, ...answers } });
  }

  private push(version: Omit<Version, 'writer'>, writer = 'somebody'): void {
    this.history.push({ ...version, writer });
  }

  private write(
    cycle: Cycle,
    { answers: input, version }: SaveInput,
    isSubmit: boolean,
    writer: string,
  ): SaveResult | SubmitResult {
    if (!this.isOpen) return { ok: false, reason: 'closed' };
    const { answers, errors } = this.check(cycle, input, isSubmit);
    const before = this.now;
    const isRepeat =
      sameAnswers(before.answers, answers) &&
      (!isSubmit ||
        (Object.keys(errors).length === 0 &&
          sameAnswers(before.submitted ?? {}, answers) &&
          before.submitted !== null));
    if (version !== this.version) {
      if (!isRepeat) {
        return { ok: false, reason: 'conflict', application: this.read() };
      }
    } else if (isSubmit && Object.keys(errors).length > 0) {
      return { ok: false, reason: 'invalid', errors };
    } else {
      this.push(
        { answers, submitted: isSubmit ? answers : before.submitted },
        writer,
      );
      this.onWrite(before, this.now, isSubmit);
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

/** A browser tab, which can show one page of the form after another. */
export class FakeTab {
  server!: FakeServer;
  storage = new FakeStorage();
  store: DraftStore | null = null;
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

  constructor(
    private name: string,
    private Store: typeof DraftStore,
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

  open(): DraftStore {
    const source = this.server.source();
    this.pages += 1;
    this.page = `${this.name}${this.pages}`;
    this.heard = source.application.version;
    const store = new this.Store(source);
    this.store = store;
    this.use(() => store.start());
    return store;
  }

  dispatch(type: string, more: object = {}): void {
    this.use(() =>
      this.window.dispatchEvent(Object.assign(new Event(type), more)),
    );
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
    const { store } = this;
    if (!store) return;
    const kept = { ...this.storage };
    this.use(() => store.retire());
    this.storage = Object.assign(new FakeStorage(), kept);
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
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error('No answer'));
      if (arrivesIn === null) {
        setTimeout(fail, 100);
        return;
      }
      setTimeout(fail, answeredIn === null ? arrivesIn + 100 : TIMEOUT_MS);
      setTimeout(() => {
        void server.answer(path, request.body, page).then((reply) => {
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
        });
      }, arrivesIn);
    });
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
    };
  });
  const { DraftStore: Store } = await import('./draft-store');
  holder.tab = new FakeTab(name, Store);
  return holder.tab;
}
