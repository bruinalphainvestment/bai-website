import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { MAX_TEXT_LENGTH } from '@/lib/portal/form/validate';

import { saveLabel } from './save-label';
import {
  FakeServer,
  formOf,
  OFFLINE,
  openTab,
  PROMPT,
  question,
  UNHEARD,
  type FakeTab,
  type Fate,
} from './testkit';

const NAME = question('name', 'shortText');
const LINK = question('link', 'url');
const ABOUT = question('about', 'longText');
const RESUME = question('resume', 'file');
const FORM = formOf(NAME, LINK, ABOUT, RESUME);
const PDF = {
  id: 'file-1',
  filename: 'resume.pdf',
  contentType: 'application/pdf',
  sizeBytes: 5,
};

let tab: FakeTab;
let phone: FakeTab;
let server: FakeServer;

beforeAll(async () => {
  tab = await openTab('tab');
  phone = await openTab('phone');
  vi.useFakeTimers();
});
afterAll(() => {
  vi.useRealTimers();
  for (const name of ['window', 'document', 'sessionStorage']) {
    Reflect.deleteProperty(globalThis, name);
  }
});
beforeEach(() => {
  server = new FakeServer(FORM);
  tab.reset(server);
  phone.reset(server);
  vi.clearAllTimers();
});

const pass = (milliseconds: number) =>
  vi.advanceTimersByTimeAsync(milliseconds);
const label = (of = tab) => saveLabel(of.store!.getState()).text;
const state = (of = tab) => of.store!.getState();

/** Gives each kind of request a fate; the rest go well. */
function fates(on: FakeTab, by: Partial<Record<string, Fate>>): void {
  on.fateOf = ({ path }) => by[path] ?? PROMPT;
}

/** A page of the form that has finished loading. */
async function load(on = tab) {
  const store = on.open();
  await pass(200);
  expect(label(on)).toBe('Saved');
  return store;
}

// ─── Submitting ──────────────────────────────────────────────────────────────

test('knows that it was submitted when the answer was lost and then it closed', async () => {
  const store = await load();
  server.closesAt = Date.now() + 5_000;
  store.set('name', 'Riley');
  fates(tab, { submit: UNHEARD, save: OFFLINE, latest: OFFLINE });
  const outcome = store.submit();
  await pass(4_000);
  expect(await outcome).toBe('unreachable');
  expect(state().submission).toBeNull();

  await pass(4_000);
  tab.fateOf = () => PROMPT;
  await pass(60_000);
  expect(state()).toMatchObject({
    block: 'closed',
    submission: { answers: { name: 'Riley' } },
  });
  expect(label()).toBe('Saved');
});

test('knows that it was submitted from a phone when it closes', async () => {
  const store = await load();
  const other = await load(phone);
  server.closesAt = Date.now() + 10_000;
  other.set('name', 'From my phone');
  const outcome = other.submit();
  await pass(500);
  expect(await outcome).toBe('submitted');

  // This page never asked in between, and finds out as it saves.
  await pass(20_000);
  store.set('about', 'Too late');
  await pass(2_000);
  expect(state()).toMatchObject({
    block: 'closed',
    submission: { answers: { name: 'From my phone' } },
    answers: { about: 'Too late' },
  });
  expect(label()).toBe('Not saved');
});

test('says "submitted" when pressing again finds it closed with the first one in', async () => {
  const store = await load();
  server.closesAt = Date.now() + 3_000;
  store.set('name', 'Riley ');
  fates(tab, { submit: UNHEARD });
  const first = store.submit();
  await pass(300);
  expect(await first).toBe('unreachable');
  // Closed, and this page hasn't noticed.
  vi.setSystemTime(Date.now() + 60_000);
  tab.fateOf = () => PROMPT;
  const second = store.submit();
  await pass(300);
  expect(await second).toBe('submitted');
  expect(server.version).toBe(1);
});

test('submits what was on the page when they pressed Submit', async () => {
  const store = await load();
  tab.fateOf = ({ path }) =>
    path === 'save' ? { arrivesIn: 500, answeredIn: 500 } : PROMPT;
  store.set('name', 'Before');
  void store.flush();
  await pass(10);
  store.set('about', 'Seen');
  const outcome = store.submit();
  store.set('about', 'Seen, and then changed');
  await pass(5_000);
  expect(await outcome).toBe('submitted');
  expect(server.history.map(({ submitted }) => submitted)).toContainEqual({
    name: 'Before',
    about: 'Seen',
  });
  expect(server.now).toMatchObject({
    answers: { about: 'Seen, and then changed' },
    submitted: { about: 'Seen' },
  });
  expect(label()).toBe('Saved');
});

test('submits the same answers again when only its own save was in the way', async () => {
  const store = await load();
  fates(tab, { save: UNHEARD });
  store.set('name', 'One');
  await pass(1_500);
  store.set('name', 'Two');
  const outcome = store.submit();
  store.set('name', 'Three');
  await pass(500);
  expect(await outcome).toBe('submitted');
  expect(server.now.submitted).toEqual({ name: 'Two' });
});

test('doesn’t submit answers that came from somewhere else since', async () => {
  const store = await load();
  store.set('name', 'Mine');
  tab.fateOf = () => ({ arrivesIn: 300, answeredIn: 300 });
  void store.flush();
  await pass(10);
  const outcome = store.submit();
  server.change({ about: 'Nobody here has seen this' });
  await pass(5_000);
  expect(await outcome).toBe('merged');
  expect(server.now.submitted).toBeNull();
  expect(state().answers).toMatchObject({
    name: 'Mine',
    about: 'Nobody here has seen this',
  });
});

test('doesn’t submit twice when the first one did arrive', async () => {
  const store = await load();
  store.set('name', 'Riley ');
  store.set('link', 'linkedin.com/in/riley');
  fates(tab, { submit: UNHEARD });
  const first = store.submit();
  await pass(300);
  expect(await first).toBe('unreachable');
  tab.fateOf = () => PROMPT;
  const second = store.submit();
  await pass(300);
  expect(await second).toBe('submitted');
  expect(server.version).toBe(1);
});

test('knows its own submission when the reply was lost and the server trimmed it', async () => {
  const store = await load();
  store.set('name', 'Riley ');
  store.set('link', 'linkedin.com/in/riley');
  fates(tab, { submit: UNHEARD });
  void store.submit();
  await pass(300);
  store.set('name', 'Riley Park');
  await pass(10_000);
  expect(state()).toMatchObject({
    clashes: null,
    mergedIn: false,
    submission: { answers: { name: 'Riley' } },
    answers: { name: 'Riley Park', link: 'linkedin.com/in/riley' },
  });
  expect(label()).toBe('Saved');
  expect(server.version).toBe(2);
});

// ─── Questions that changed ──────────────────────────────────────────────────

test('never writes with old questions, not even once', async () => {
  const store = await load();
  store.set('about', 'Long and dear');
  await pass(2_000);
  expect(label()).toBe('Saved');

  // A page without the question, which then comes back.
  server.sections = formOf(NAME);
  phone.open();
  await pass(200);
  server.sections = FORM;
  phone.store!.set('name', 'Riley');
  await pass(3_000);
  expect(server.now.answers).toEqual({ about: 'Long and dear' });
  expect(state(phone)).toMatchObject({ formChanged: true, block: null });
  expect(label(phone)).toBe('Not saved');

  // Loading it again keeps both.
  phone.leave();
  phone.open();
  await pass(3_000);
  expect(server.now.answers).toEqual({ about: 'Long and dear', name: 'Riley' });
  expect(label(phone)).toBe('Saved');
});

test('says that these answers weren’t submitted when the questions changed', async () => {
  const store = await load();
  store.set('name', 'Riley');
  server.sections = formOf(NAME, question('new'));
  const outcome = store.submit();
  await pass(300);
  expect(await outcome).toBe('formChanged');
  expect(server.version).toBe(0);
  expect(tab.backup).toEqual({ name: 'Riley' });
});

// ─── Closing the page ────────────────────────────────────────────────────────

test.each([
  ['the save before it arrives first', 100, 200],
  ['the save before it arrives last', 400, 200],
  ['the save before it is lost', null, 200],
])('saves the newest edit as the tab closes: %s', async (_, first, last) => {
  const store = await load();
  const arrivals = [first, last];
  tab.fateOf = () => ({ arrivesIn: arrivals.shift() ?? null, answeredIn: 5 });
  store.set('name', 'Almost');
  void store.flush();
  await pass(10);
  store.set('name', 'Almost done');
  tab.close();
  await pass(1_000);
  expect(server.now.answers).toEqual({ name: 'Almost done' });
});

test('as the tab closes, goes after a submit and never instead of it', async () => {
  const store = await load();
  const arrivals = [300, 100];
  tab.fateOf = () => ({ arrivesIn: arrivals.shift() ?? null, answeredIn: 5 });
  store.set('name', 'Submitted');
  void store.submit();
  await pass(10);
  store.set('name', 'Changed after');
  tab.close();
  await pass(1_000);
  // The edit got there first, so it is lost. The submission isn't.
  expect(server.now.submitted).toEqual({ name: 'Submitted' });

  tab.fateOf = () => PROMPT;
  const again = await load();
  arrivals.push(100, 300);
  tab.fateOf = () => ({ arrivesIn: arrivals.shift() ?? null, answeredIn: 5 });
  again.set('name', 'Submitted again');
  void again.submit();
  await pass(10);
  again.set('name', 'Changed again');
  tab.close();
  await pass(1_000);
  expect(server.now).toMatchObject({
    submitted: { name: 'Submitted again' },
    answers: { name: 'Changed again' },
  });
});

test('as the tab closes, never writes over what another tab saved', async () => {
  const store = await load();
  tab.fateOf = () => ({ arrivesIn: 300, answeredIn: 5 });
  store.set('name', 'Mine');
  void store.flush();
  await pass(10);
  store.set('name', 'Mine too');
  // The version this page expects is somebody else's by then.
  server.change({ about: 'Theirs' });
  tab.close();
  await pass(1_000);
  expect(server.now.answers).toEqual({ about: 'Theirs' });
});

test('as the tab closes, the second save in a row doesn’t get ahead of a submit either', async () => {
  const store = await load();
  const arrivals = [500, 100, 100];
  tab.fateOf = () => ({ arrivesIn: arrivals.shift() ?? null, answeredIn: 5 });
  store.set('name', 'Submitted');
  void store.submit();
  await pass(10);
  store.set('name', 'Changed');
  tab.hide();
  store.set('name', 'Changed again');
  tab.close();
  await pass(1_000);
  expect(tab.requests.slice(-3).map(({ path }) => path)).toEqual([
    'submit',
    'save',
    'save',
  ]);
  expect(server.now.submitted).toEqual({ name: 'Submitted' });
  expect(server.failure).toBeNull();
});

test('submits what officers already have, which writes nothing', async () => {
  const store = await load();
  store.set('name', 'Riley');
  void store.submit();
  await pass(500);
  expect(server.version).toBe(1);

  const again = store.submit();
  await pass(500);
  expect(await again).toBe('submitted');
  expect(server.version).toBe(1);
  expect(label()).toBe('Saved');
  expect(tab.backup).toBeNull();

  // An edit that follows such a submit has nothing to wait for.
  void store.submit();
  await pass(10);
  store.set('name', 'Riley Park');
  tab.close();
  await pass(1_000);
  expect(server.now).toMatchObject({
    submitted: { name: 'Riley' },
    answers: { name: 'Riley Park' },
  });
});

test('warns before the tab closes while a submit waits for its turn', async () => {
  const store = tab.open();
  void store.submit();
  // Everything is saved, and only the check that came first is in flight.
  expect(state().isUnsaved).toBe(false);
  expect(tab.warns).toBe(true);
  await pass(1_000);
  expect(server.now.submitted).toEqual({});
  expect(tab.warns).toBe(false);
});

// ─── A copy in the tab ───────────────────────────────────────────────────────

/** A page that went away before it could save. */
async function leaveBackup() {
  const store = await load();
  tab.fateOf = () => OFFLINE;
  store.set('name', 'Only in this tab');
  tab.leave();
  await pass(200);
  tab.fateOf = () => PROMPT;
  expect(tab.backup).toEqual({ name: 'Only in this tab' });
}

test('finds what an earlier page left, also when React renders twice', async () => {
  await leaveBackup();
  const store = tab.open({ rendersTwice: true });
  expect(store.getState().answers).toEqual({ name: 'Only in this tab' });
  expect(label()).not.toBe('Saved');
  await pass(3_000);
  expect(server.now.answers).toEqual({ name: 'Only in this tab' });
  expect(label()).toBe('Saved');
  expect(tab.backup).toBeNull();
});

test('leaves the copy alone until the page is really there', async () => {
  await leaveBackup();
  // Rendered, twice even, and then given up on.
  tab.render(server.source());
  tab.render(server.source());
  expect(tab.backup).toEqual({ name: 'Only in this tab' });
  // The same with other questions, which takes a new store.
  server.sections = formOf(NAME);
  await pass(10);
  tab.render(server.source());
  expect(tab.backup).toEqual({ name: 'Only in this tab' });
  // Signing out from there saves it too.
  expect(await signOut()).toBe(false);
  server.sections = FORM;
  expect(await signOut()).toBe(true);
  expect(server.now.answers).toEqual({ name: 'Only in this tab' });
});

test('signing out waits for a submit that is waiting for its turn', async () => {
  server.change({ name: 'Ada' });
  // Everything is saved, but the first look at the server is slow.
  fates(tab, { latest: { arrivesIn: 250, answeredIn: 250 } });
  const store = tab.open();
  const outcome = store.submit();
  expect(await signOut()).toBe(true);
  expect(await outcome).toBe('submitted');
  expect(server.now.submitted).toEqual({ name: 'Ada' });
});

async function signOut(): Promise<boolean> {
  const out = tab.signOut();
  await pass(1_000);
  return out;
}

// ─── Two places at once ──────────────────────────────────────────────────────

test('an old save without an answer doesn’t undo what another tab did since', async () => {
  const store = await load();
  fates(tab, { save: UNHEARD, latest: OFFLINE });
  store.set('name', 'A');
  await pass(1_500);
  expect(server.now.answers).toEqual({ name: 'A' });
  // Another tab changes it, and then puts exactly that back.
  server.change({ name: 'B' });
  server.change({ name: 'A' });
  store.set('name', 'C');
  tab.fateOf = () => PROMPT;
  await pass(10_000);
  expect(state().clashes).toEqual([{ key: 'name', mine: 'C', theirs: 'A' }]);
});

test('isn’t saved while an edit may still arrive behind the one before it', async () => {
  const store = await load();
  store.set('name', 'A');
  await pass(2_000);
  // Cleared, which arrives without an answer. Then typed, and cleared again.
  const arrivals = [100, 30_000, 200];
  const answers = [null, null, 5];
  tab.fateOf = ({ path }) =>
    path === 'save'
      ? { arrivesIn: arrivals.shift()!, answeredIn: answers.shift()! }
      : OFFLINE;
  store.set('name', '');
  void store.flush();
  await pass(10);
  store.set('name', 'Oops');
  tab.hide();
  await pass(10);
  store.set('name', '');
  tab.hide();
  await pass(1_000);
  tab.fateOf = () => PROMPT;
  await pass(60_000);
  expect(server.now.answers.name ?? '').toBe('');
  expect(label()).toBe('Saved');
});

test('isn’t saved while an undone edit may still arrive', async () => {
  const store = await load();
  tab.fateOf = ({ path }) =>
    path === 'save' ? { arrivesIn: 21_000, answeredIn: 5 } : PROMPT;
  store.set('name', 'Oops');
  await pass(1_000);
  store.set('name', '');
  await pass(20_100);
  expect(label()).not.toBe('Saved');
  tab.fateOf = () => PROMPT;
  await pass(10_000);
  expect(label()).toBe('Saved');
  expect(server.now.answers.name ?? '').toBe('');
});

/** A page that is asking which of two names to keep. */
async function loadWithClash() {
  const store = await load();
  store.set('name', 'Mine');
  server.change({ name: 'Theirs' });
  await pass(2_000);
  expect(state().clashes).toEqual([
    { key: 'name', mine: 'Mine', theirs: 'Theirs' },
  ]);
  return store;
}

test('keeps an upload that finishes while a clash is being settled', async () => {
  const store = await loadWithClash();
  tab.uploads = [{ ok: true, file: PDF as never }];
  await store.upload('resume', new File(['hello'], 'resume.pdf'));
  expect(tab.backup).toEqual({ name: 'Mine', resume: 'file-1' });
  expect(server.version).toBe(1);

  store.resolveClashes({ name: 'theirs' });
  await pass(500);
  expect(server.now.answers).toEqual({ name: 'Theirs', resume: 'file-1' });
  expect(label()).toBe('Saved');
});

test('asks about an upload too when the other side also changed the file', async () => {
  const store = await load();
  server.change({ name: 'Theirs', resume: 'their-file' });
  store.set('name', 'Mine');
  await pass(2_000);
  store.set('resume', 'my-file');
  expect(state().clashes?.map(({ key }) => key)).toEqual(['name', 'resume']);
});

test('a save in line behind a clash waits for the answer too', async () => {
  const store = await load();
  server.change({ name: 'Theirs' });
  store.set('name', 'Mine');
  void store.flush();
  void store.flush();
  void store.retry();
  await pass(10_000);
  expect(state().clashes).toHaveLength(1);
  expect(server.version).toBe(1);
});

test('mentions edits from elsewhere only when there are some', async () => {
  const store = tab.open();
  // Typed before the first check is back.
  store.set('name', 'Mine');
  await pass(2_000);
  expect(state()).toMatchObject({ mergedIn: false, answers: { name: 'Mine' } });

  store.set('name', 'Mine again');
  server.change({ about: 'Theirs' });
  await pass(2_000);
  expect(state()).toMatchObject({
    mergedIn: true,
    answers: { name: 'Mine again', about: 'Theirs' },
  });
});

// ─── Trouble ─────────────────────────────────────────────────────────────────

test('saves again after a failed save was undone', async () => {
  const store = await load();
  fates(tab, { save: OFFLINE });
  store.set('name', 'Lost');
  await pass(1_500);
  expect(label()).toBe('Not saved, trying again');
  store.set('name', '');
  tab.fateOf = () => PROMPT;
  await pass(3_000);
  expect(label()).toBe('Saved');
  store.set('name', 'Next');
  await pass(3_000);
  expect(server.now.answers.name).toBe('Next');
  expect(tab.backup).toBeNull();
});

test('undoing during a retry also undoes what a reload would bring back', async () => {
  const store = await load();
  store.set('name', 'Submitted');
  void store.submit();
  await pass(500);
  fates(tab, { save: UNHEARD, latest: OFFLINE });
  store.set('name', 'A mistake');
  await pass(1_500);
  expect(tab.backup).toEqual({ name: 'A mistake' });
  store.discardChanges();
  expect(tab.backup).toEqual({ name: 'Submitted' });
  tab.fateOf = () => PROMPT;
  await pass(10_000);
  expect(server.now.answers).toEqual({ name: 'Submitted' });
  expect(label()).toBe('Saved');
});

test('goes on trying by itself when a try fails while signed out', async () => {
  const store = await load();
  server.isSignedIn = false;
  store.set('name', 'Riley');
  await pass(2_000);
  expect(state().block).toBe('signedOut');
  tab.fateOf = () => OFFLINE;
  tab.dispatch('focus');
  await pass(500);
  tab.fateOf = () => PROMPT;
  server.isSignedIn = true;
  await pass(5_000);
  expect(label()).toBe('Saved');
  expect(state().block).toBeNull();
});

test('keeps text that is too long on the page, and says that it isn’t saved', async () => {
  const store = await load();
  const long = 'a'.repeat(MAX_TEXT_LENGTH + 5);
  store.set('about', long);
  await pass(3_000);
  expect(server.now.answers.about).toHaveLength(MAX_TEXT_LENGTH);
  expect(state().answers.about).toHaveLength(long.length);
  expect(state().isUnsaved).toBe(true);
  expect(state().serverErrors.about).toContain('Shorten this');
  expect(label()).toBe('Not all saved');
  // Once is enough, and the rest still saves.
  expect(server.version).toBe(1);
  store.set('name', 'Riley');
  await pass(3_000);
  expect(server.version).toBe(2);
  expect(label()).toBe('Not all saved');
  tab.leave();
  tab.open();
  await pass(3_000);
  expect(state().answers.about).toHaveLength(long.length);
  expect(label()).toBe('Not all saved');
});

test('says to upload a file again for as long as it is missing', async () => {
  const store = await load();
  server.lostFiles.add('gone');
  store.set('resume', 'gone');
  await pass(3_000);
  const message = { resume: 'Upload this file again.' };
  expect(state().serverErrors).toEqual(message);
  store.set('name', 'Riley');
  await pass(3_000);
  expect(server.now.answers).toEqual({ name: 'Riley' });
  expect(state().serverErrors).toEqual(message);
  store.set('resume', 'another');
  expect(state().serverErrors).toEqual({});
});

test('takes the time left from every answer, and asks when that is up', async () => {
  const store = await load();
  // Decided after the page had loaded, so only a save brings the news.
  server.closesAt = Date.now() + 60_000;
  store.set('name', 'Riley');
  await pass(50_000);
  expect(label()).toBe('Saved');
  store.set('about', 'Just in time');
  await pass(9_000);
  expect(server.now.answers.about).toBe('Just in time');
  expect(state().block).toBeNull();
  await pass(2_000);
  expect(state().block).toBe('closed');
  expect(label()).toBe('Saved');
});
