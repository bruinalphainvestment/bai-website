import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Answers, Question } from '@/lib/portal/types';

import { postFile, postLatest, postSave, postSubmit } from './api';
import { DraftStore } from './draft-store';
import type { MyApplication, SaveResponse } from './protocol';

vi.mock('./api', () => ({
  postFile: vi.fn(),
  postLatest: vi.fn(),
  postSave: vi.fn(),
  postSubmit: vi.fn(),
}));

const ID = 'application-1';
const BACKUP = `bai-application-${ID}`;
const storage = new Map<string, string>();

function question(
  key: string,
  type: Question['type'],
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

function application(
  answers: Answers,
  version: number,
  submittedAnswers: Answers | null = null,
): MyApplication {
  return {
    id: ID,
    cycleId: 'cycle-1',
    answers,
    version,
    savedAt: '2027-01-04T20:00:00.000Z',
    submittedAt: submittedAnswers && '2027-01-04T20:00:00.000Z',
    submittedAnswers,
    submittedForm: null,
    hasUnsubmittedChanges: false,
    releasedStage: null,
    releasedAt: null,
    files: {},
  };
}

function open(from: MyApplication): DraftStore {
  return new DraftStore({
    cycle: {
      id: 'cycle-1',
      title: 'Winter 2027',
      closesAt: null,
      intro: null,
      confirmation: { heading: '', body: '' },
      sections: [
        {
          key: 'about',
          title: 'About You',
          description: null,
          questions: [
            question('name', 'shortText'),
            question('link', 'url'),
            question('resume', 'file'),
          ],
        },
      ],
    },
    account: 'person-1',
    formId: 'form-1',
    application: from,
    loadedAt: '2027-01-04T20:00:00.000Z',
  });
}

const accepted = (version: number): SaveResponse => ({
  ok: true,
  version,
  savedAt: '2027-01-04T20:00:00.000Z',
  errors: {},
  formId: 'form-1',
});

function latest(from: MyApplication, more: object = {}) {
  return {
    ok: true as const,
    application: from,
    isOpen: true,
    closesIn: null,
    formId: 'form-1',
    ...more,
  };
}

const offline = () => Promise.reject(new Error('offline'));
const sentAnswers = () =>
  vi.mocked(postSave).mock.calls.map(([body]) => body.answers);
const backup = () => JSON.parse(storage.get(BACKUP) ?? 'null') as unknown;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  storage.clear();
});

/** A store that is asking which of two names to keep. */
async function openWithClash(): Promise<DraftStore> {
  const store = open(application({ name: 'Start' }, 1));
  vi.mocked(postSave).mockResolvedValueOnce({
    ok: false,
    reason: 'conflict',
    application: application({ name: 'Theirs' }, 2),
    formId: 'form-1',
  });
  store.set('name', 'Mine');
  await store.flush();
  expect(store.getState().clashes).toEqual([
    { key: 'name', mine: 'Mine', theirs: 'Theirs' },
  ]);
  return store;
}

test('keeps an upload that finishes while a clash is being settled', async () => {
  const store = await openWithClash();
  const file = {
    id: 'file-1',
    filename: 'resume.pdf',
    contentType: 'application/pdf',
    sizeBytes: 5,
  };
  vi.mocked(postFile).mockReturnValue({
    reply: Promise.resolve({ ok: true, file } as never),
    cancel: () => {},
  });
  await store.upload('resume', new File(['hello'], 'resume.pdf'));
  expect(backup()).toMatchObject({
    answers: { name: 'Mine', resume: 'file-1' },
    base: { name: 'Start' },
  });

  vi.mocked(postSave).mockResolvedValueOnce(accepted(3));
  store.resolveClashes({ name: 'theirs' });
  await vi.runAllTimersAsync();
  expect(store.getState().answers).toEqual({ name: 'Theirs', resume: 'file-1' });
  expect(store.getState().saving).toBe('idle');
  expect(sentAnswers().at(-1)).toEqual({ name: 'Theirs', resume: 'file-1' });
});

test('asks about an upload too when the other side also changed the file', async () => {
  const store = open(application({ name: 'Start' }, 1));
  vi.mocked(postSave).mockResolvedValueOnce({
    ok: false,
    reason: 'conflict',
    application: application({ name: 'Theirs', resume: 'their-file' }, 2),
    formId: 'form-1',
  });
  store.set('name', 'Mine');
  await store.flush();
  store.set('resume', 'my-file');
  expect(store.getState().clashes?.map(({ key }) => key)).toEqual([
    'name',
    'resume',
  ]);
});

test('saves again after a failed save was undone', async () => {
  const store = open(application({ name: 'Start' }, 1));
  vi.mocked(postSave).mockImplementationOnce(offline);
  store.set('name', 'Lost');
  await store.flush();
  expect(store.getState().saving).toBe('retrying');

  // Put back as it was, and then they leave the section.
  vi.mocked(postLatest).mockResolvedValueOnce(
    latest(application({ name: 'Start' }, 1)),
  );
  store.set('name', 'Start');
  await store.flush();
  expect(store.getState().saving).toBe('idle');

  vi.mocked(postSave).mockResolvedValueOnce(accepted(2));
  store.set('name', 'Next');
  await vi.runAllTimersAsync();
  expect(sentAnswers().at(-1)).toEqual({ name: 'Next' });
  expect(store.getState()).toMatchObject({
    saving: 'idle',
    saved: { name: 'Next' },
  });
  expect(backup()).toBeNull();
});

test('undoing during a retry also undoes what a reload would bring back', async () => {
  const submitted = { name: 'Submitted' };
  const store = open(application(submitted, 1, submitted));
  vi.mocked(postSave).mockImplementationOnce(offline);
  store.set('name', 'A mistake');
  await store.flush();
  expect(backup()).toMatchObject({ answers: { name: 'A mistake' } });

  // The save did arrive, so the server has the mistake.
  vi.mocked(postLatest).mockResolvedValueOnce(
    latest(application({ name: 'A mistake' }, 2, submitted)),
  );
  vi.mocked(postSave).mockResolvedValueOnce(accepted(3));
  store.discardChanges();
  expect(backup()).toMatchObject({ answers: submitted });
  await vi.runAllTimersAsync();
  expect(store.getState().answers).toEqual(submitted);
  expect(store.getState().saved).toEqual(submitted);
  expect(sentAnswers().at(-1)).toEqual(submitted);
  expect(backup()).toBeNull();
});

test('knows its own submission when the reply was lost and the server trimmed it', async () => {
  const store = open(application({ name: 'Start' }, 1));
  const typed = { name: 'Riley ', link: 'linkedin.com/in/riley' };
  const stored = { name: 'Riley', link: 'https://linkedin.com/in/riley' };
  store.set('name', typed.name);
  store.set('link', typed.link);
  vi.mocked(postSubmit).mockImplementationOnce(offline);
  expect(await store.submit()).toBe('unreachable');

  // Typing goes on, and then the connection is back.
  store.set('name', 'Riley Park');
  vi.mocked(postLatest).mockResolvedValueOnce(
    latest(application(stored, 2, stored)),
  );
  vi.mocked(postSave).mockResolvedValueOnce(accepted(3));
  await vi.runAllTimersAsync();
  expect(store.getState()).toMatchObject({
    clashes: null,
    mergedIn: false,
    submission: { answers: stored },
    answers: { name: 'Riley Park', link: stored.link },
    saving: 'idle',
  });
});

test('a save in line behind a clash waits for the answer too', async () => {
  const store = open(application({ name: 'Start' }, 1));
  vi.mocked(postSave).mockImplementation(async ({ version }) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return version < 2
      ? {
          ok: false,
          reason: 'conflict',
          application: application({ name: 'Theirs' }, 2),
          formId: 'form-1',
        }
      : accepted(version + 1);
  });
  store.set('name', 'Mine');
  void store.flush();
  void store.flush();
  void store.retry();
  await vi.runAllTimersAsync();
  expect(store.getState().clashes).toHaveLength(1);
  expect(postSave).toHaveBeenCalledTimes(1);
});

test('mentions edits from elsewhere only when there are some', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  const store = open(application({ name: 'Start' }, 1));
  vi.mocked(postSave).mockResolvedValue(accepted(3));
  vi.mocked(postLatest).mockResolvedValueOnce(
    latest(application({ name: 'Start' }, 1)),
  );
  // Typed before the first check is back.
  store.start();
  store.set('name', 'Mine');
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getState()).toMatchObject({
    mergedIn: false,
    answers: { name: 'Mine' },
  });

  vi.mocked(postLatest).mockResolvedValueOnce(
    latest(application({ name: 'Start', link: 'https://a.example' }, 2)),
  );
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getState()).toMatchObject({
    mergedIn: true,
    answers: { name: 'Mine', link: 'https://a.example' },
  });
});

test('doesn’t submit twice when the first one did arrive', async () => {
  const store = open(application({}, 1));
  store.set('name', 'Riley ');
  vi.mocked(postSubmit).mockImplementationOnce(offline);
  expect(await store.submit()).toBe('unreachable');
  vi.mocked(postSubmit).mockResolvedValueOnce({
    ok: false,
    reason: 'conflict',
    application: application({ name: 'Riley' }, 2, { name: 'Riley' }),
    formId: 'form-1',
  });
  expect(await store.submit()).toBe('submitted');
  expect(postSubmit).toHaveBeenCalledTimes(2);
});

test('sends one request at a time, however many are waiting', async () => {
  const store = open(application({}, 1));
  let version = 1;
  let active = 0;
  /** A server that takes a while and refuses an old version. */
  const serve = async <T>(sent: number, reply: (version: number) => T) => {
    active += 1;
    expect(active).toBe(1);
    expect(sent).toBe(version);
    await new Promise((resolve) => setTimeout(resolve, 100));
    active -= 1;
    version += 1;
    return reply(version);
  };
  vi.mocked(postSave).mockImplementation((body) =>
    serve(body.version, accepted),
  );
  vi.mocked(postSubmit).mockImplementation((body) =>
    serve(body.version, (next) => ({
      ok: true as const,
      application: application(body.answers, next, body.answers),
      formId: 'form-1',
    })),
  );

  store.set('name', 'One');
  const waiting = [store.flush()];
  await vi.advanceTimersByTimeAsync(10);
  store.set('name', 'Two');
  waiting.push(store.flush(), store.flush());
  const outcome = store.submit();
  waiting.push(store.retry());
  vi.mocked(postLatest).mockImplementation(() =>
    serve(version, () => latest(application({ name: 'Two' }, version))),
  );
  await vi.runAllTimersAsync();
  await Promise.all(waiting);
  expect(await outcome).toBe('submitted');
  expect(vi.mocked(postSubmit).mock.calls[0]?.[0]).toMatchObject({
    application: ID,
    answers: { name: 'Two' },
  });
});

test('takes the time left from the server, and asks it when that is up', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  const store = open(application({ name: 'Start' }, 1));
  vi.mocked(postLatest).mockResolvedValue(
    latest(application({ name: 'Start' }, 1), { closesIn: 60_000 }),
  );
  expect(store.getState().saving).toBe('checking');
  const stop = store.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getState()).toMatchObject({ saving: 'idle', block: null });

  vi.mocked(postLatest).mockResolvedValue(
    latest(application({ name: 'Start' }, 1), { isOpen: false, closesIn: -500 }),
  );
  await vi.advanceTimersByTimeAsync(59_000);
  expect(store.getState().block).toBeNull();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(store.getState()).toMatchObject({ saving: 'idle', block: 'closed' });
  stop();
});
