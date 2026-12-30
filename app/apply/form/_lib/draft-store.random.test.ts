/**
 * Two pages of one application, used by someone who does everything in the
 * worst order, on a connection that loses requests and answers. Whatever
 * happens, what `check` says must hold after every step. A failure names its
 * seed. To see that run step by step, or to try more of them:
 *
 *   SEED=12 bun run test draft-store.random
 *   RUNS=20000 bun run test draft-store.random
 */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';

import { validateAnswers } from '@/lib/portal/form/validate';
import type { Answers, FormSection } from '@/lib/portal/types';

import { asSubmitted, sameAnswers } from '../../_components/answers';
import type { SubmitOutcome } from './draft-store';
import { saveLabel } from './save-label';
import {
  FakeServer,
  formOf,
  openTab,
  question,
  type FakeTab,
  type Fate,
} from './testkit';

const RUNS = Number(process.env.RUNS ?? 1000);
const STEPS = 70;
const ONLY = process.env.SEED ? Number(process.env.SEED) : null;

const FORM = formOf(question('name'), question('about'));
/** What officers change the form to while people have it open. */
const FORMS: FormSection[][] = [
  FORM,
  formOf(question('name'), question('about'), question('extra')),
  formOf(question('name'), question('about', 'longText', { help: 'New' })),
  formOf(question('name')),
];

let tabs: FakeTab[];
beforeAll(async () => {
  tabs = [await openTab('a'), await openTab('b')];
  vi.useFakeTimers();
});
afterAll(() => {
  vi.useRealTimers();
  for (const name of ['window', 'document', 'sessionStorage']) {
    Reflect.deleteProperty(globalThis, name);
  }
});

/** The same numbers for the same seed. */
function randomFrom(seed: number) {
  let state = seed + 0x6d2b79f5;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    upTo: (max: number) => Math.floor(next() * max),
    chance: (share: number) => next() < share,
    pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!,
  };
}

const wordsIn = (answers: Answers | null | undefined, key: string) =>
  String(answers?.[key] ?? '')
    .split(' ')
    .filter(Boolean);
const keysOf = (sections: FormSection[]) =>
  sections.flatMap((section) => section.questions.map(({ key }) => key));

class Run {
  private random;
  private server = new FakeServer(FORM);
  /** Every word that was typed and that nobody has deleted since, by its question. */
  private words = new Map<string, string>();
  private wordCount = 0;
  /** What was on the page each time someone pressed Submit. */
  private seen: Answers[] = [];
  private isBad = false;
  readonly log: string[] = [];

  constructor(seed: number) {
    this.random = randomFrom(seed);
    const { random, server } = this;
    if (random.chance(0.4)) {
      server.closesAt = Date.now() + 20_000 + random.upTo(120_000);
    }
    server.onWrite = (before, after, isSubmit) => {
      // The server keeps no answers to questions that the form no longer has.
      for (const key of Object.keys(before.answers)) {
        if (!keysOf(server.sections).includes(key)) {
          this.forget(key, wordsIn(before.answers, key));
        }
      }
      if (!isSubmit) return;
      // (d) Officers get only what someone was looking at.
      const isSeen = this.seen.some((answers) =>
        sameAnswers(answers, after.submitted ?? {}),
      );
      expect(isSeen, 'officers got answers nobody submitted').toBe(true);
    };
    for (const tab of tabs) {
      tab.reset(server);
      tab.fateOf = () => this.fate();
    }
  }

  private fate(): Fate {
    const { random } = this;
    if (!this.isBad) {
      return { arrivesIn: random.upTo(400), answeredIn: random.upTo(400) };
    }
    if (random.chance(0.2)) return { arrivesIn: null, answeredIn: null };
    // Some arrive long after the page has stopped waiting.
    const arrivesIn = random.upTo(random.chance(0.15) ? 30_000 : 3_000);
    return {
      arrivesIn,
      answeredIn: random.chance(0.3) ? null : random.upTo(3_000),
    };
  }

  private forget(key: string, words: string[], except: string[] = []): void {
    for (const word of words) {
      if (this.words.get(word) === key && !except.includes(word)) {
        this.words.delete(word);
      }
    }
  }

  private open(tab: FakeTab): void {
    if (!this.server.isSignedIn) return;
    // The page sends them to their status. What was in the tab stays there.
    if (!this.server.isOpen) return;
    for (const key of Object.keys(tab.backup ?? {})) {
      if (!keysOf(this.server.sections).includes(key)) {
        this.forget(key, wordsIn(tab.backup, key));
      }
    }
    tab.open();
  }

  private edit(tab: FakeTab): string {
    const { random } = this;
    const store = tab.store!;
    const key = random.pick(keysOf(store.cycle.sections));
    const now = store.getState().answers[key];
    const old = typeof now === 'string' ? now : '';
    this.wordCount += 1;
    const word = `w${this.wordCount}`;
    const isNew = random.chance(0.15);
    if (random.chance(0.08)) {
      this.forget(key, wordsIn({ [key]: old }, key));
      store.set(key, '');
      return `clears ${key}`;
    }
    if (isNew) this.forget(key, wordsIn({ [key]: old }, key));
    this.words.set(word, key);
    const end = random.chance(0.3) ? ' ' : '';
    store.set(key, `${isNew ? '' : old.trimEnd()} ${word}${end}`.trimStart());
    return `${isNew ? 'replaces' : 'adds to'} ${key}: ${word}`;
  }

  private submit(tab: FakeTab): string {
    const store = tab.store!;
    const { answers, submitting, block } = store.getState();
    if (submitting || block) return 'can’t submit';
    const { sections } = store.cycle;
    const seen = asSubmitted(sections, answers);
    this.seen.push(seen);
    const { page } = tab;
    void store.submit().then((outcome) => {
      this.log.push(`  ${page}: ${outcome}`);
      this.checkOutcome(tab, page, outcome, seen);
    });
    return 'submits';
  }

  private failed: unknown = null;
  /** (c) What the page says right after someone pressed Submit. */
  private checkOutcome(
    tab: FakeTab,
    page: string,
    outcome: SubmitOutcome,
    seen: Answers,
  ): void {
    if (tab.page !== page) return;
    const isSubmitted = this.server.history.some(
      ({ submitted }) => submitted !== null && sameAnswers(submitted, seen),
    );
    if (outcome === 'submitted' && !isSubmitted) {
      this.failed ??= new Error('said "submitted" and it was not');
    }
  }

  private resolve(tab: FakeTab): string {
    const store = tab.store!;
    const clashes = store.getState().clashes ?? [];
    const keep: Record<string, 'mine' | 'theirs'> = {};
    for (const { key, mine, theirs } of clashes) {
      const side = this.random.pick(['mine', 'theirs'] as const);
      keep[key] = side;
      const [kept, dropped] = side === 'mine' ? [mine, theirs] : [theirs, mine];
      this.forget(
        key,
        wordsIn({ [key]: dropped ?? '' }, key),
        wordsIn({ [key]: kept ?? '' }, key),
      );
    }
    store.resolveClashes(keep);
    return `chooses ${JSON.stringify(keep)}`;
  }

  private discard(tab: FakeTab): string {
    const store = tab.store!;
    const { answers, submission } = store.getState();
    if (!submission) return 'has nothing to go back to';
    for (const key of Object.keys(answers)) {
      this.forget(
        key,
        wordsIn(answers, key),
        wordsIn(submission.answers, key),
      );
    }
    store.discardChanges();
    return 'goes back to what was submitted';
  }

  private closeTab(tab: FakeTab): string {
    tab.close();
    // They were warned that it wasn't all saved.
    for (const [word, key] of this.words) {
      if (!this.isKept(word, key)) this.words.delete(word);
    }
    return 'closes the tab';
  }

  /** Something the person, the club or the connection does. */
  private act(): string {
    const { random, server } = this;
    if (random.chance(0.06)) {
      this.isBad = !this.isBad;
      return `the connection is ${this.isBad ? 'bad' : 'good'}`;
    }
    if (random.chance(0.03)) {
      server.sections = random.pick(FORMS);
      return `the form has ${keysOf(server.sections).join()}`;
    }
    if (random.chance(0.02)) {
      server.isSignedIn = !server.isSignedIn;
      return server.isSignedIn ? 'signs in' : 'the session ends';
    }
    const tab = random.pick(tabs);
    if (!tab.store) {
      this.open(tab);
      return `opens ${tab.page}`;
    }
    const { page } = tab;
    const { clashes, formChanged } = tab.store.getState();
    // The question is in front of everything else.
    if (clashes && random.chance(0.4)) return `${page} ${this.resolve(tab)}`;
    if (formChanged && random.chance(0.2)) {
      tab.leave();
      this.open(tab);
      return `${page} is loaded again`;
    }
    const choice = random.upTo(100);
    if (choice < 5) {
      tab.leave();
      this.open(tab);
      return `${page} is loaded again`;
    }
    if (choice < 7) return `${page} ${this.closeTab(tab)}`;
    if (choice < 12) {
      tab.hide();
      return `${page} is hidden for a moment`;
    }
    if (choice < 18) {
      tab.dispatch('focus');
      return `${page} gets focus`;
    }
    if (choice < 20) {
      tab.dispatch('pageshow', { persisted: true });
      return `${page} comes back from the past`;
    }
    if (clashes) return `${page} waits`;
    if (choice < 32) return `${page} ${this.submit(tab)}`;
    if (choice < 35) return `${page} ${this.discard(tab)}`;
    if (choice < 42) {
      void tab.store.flush();
      return `${page} goes to another section`;
    }
    return `${page} ${this.edit(tab)}`;
  }

  private isKept(word: string, key: string): boolean {
    return [
      this.server.now.answers,
      ...tabs.flatMap((tab) => [tab.store?.getState().answers, tab.backup]),
    ].some((answers) => wordsIn(answers, key).includes(word));
  }

  private check(): void {
    if (this.failed) throw this.failed;
    const { server } = this;
    // (a) Nothing that was typed is gone everywhere.
    for (const [word, key] of this.words) {
      expect(this.isKept(word, key), `${word} in ${key} is lost`).toBe(true);
    }
    for (const { store, page, heard } of tabs) {
      if (!store) continue;
      const state = store.getState();
      const { sections } = store.cycle;

      // (b) "Saved" means that the server got exactly this, and that nothing
      // from this page has come after it.
      if (saveLabel(state).text === 'Saved') {
        const last = server.history.findLastIndex(({ answers }) =>
          sameAnswers(
            validateAnswers(sections, answers, 'draft').answers,
            state.answers,
          ),
        );
        expect(last, `${page} says "Saved" and it isn’t`).not.toBe(-1);
        const later = server.history.slice(last + 1);
        expect(
          later.some(({ writer }) => writer === page),
          `${page} says "Saved" and then wrote something else`,
        ).toBe(false);
      }

      // (c) What it says officers have is what they had when it last heard.
      // Once it says that applications have closed, that is for good.
      const { submitted } =
        state.block === 'closed' ? server.now : server.history[heard]!;
      const said = state.submission?.answers ?? null;
      const isTrue =
        submitted === null || said === null
          ? submitted === said
          : sameAnswers(
              validateAnswers(sections, submitted, 'draft').answers,
              said,
            );
      expect(isTrue, `${page} is wrong about what was submitted`).toBe(true);
      if (state.block === 'closed') expect(server.isOpen).toBe(false);

      // It never says that it will try again without a time for it.
      if (state.saving === 'retrying' || state.saving === 'waiting') {
        expect(vi.getTimerCount(), `${page} is stuck`).toBeGreaterThan(0);
      }
    }
  }

  private async pass(milliseconds: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(milliseconds);
    if (ONLY !== null) this.describe();
    this.check();
  }

  private describe(): void {
    const { server } = this;
    const { answers, submitted, writer } = server.now;
    this.log.push(
      `    server v${server.version} by ${writer}: ${JSON.stringify(answers)}` +
        ` submitted ${JSON.stringify(submitted)}`,
    );
    for (const { store, page, backup } of tabs) {
      const state = store?.getState();
      this.log.push(
        `    ${page || 'no page'}: ${JSON.stringify(state?.answers)}` +
          ` ${state && saveLabel(state).text} ${state?.block ?? ''}` +
          `${state?.formChanged ? ' form changed' : ''}` +
          ` backup ${JSON.stringify(backup)}`,
      );
    }
  }

  async play(): Promise<void> {
    for (const tab of tabs) this.open(tab);
    for (let step = 0; step < STEPS; step += 1) {
      this.log.push(this.act());
      this.check();
      const isLong = this.random.chance(0.08);
      await this.pass(this.random.upTo(isLong ? 25_000 : 1_500));
    }
    await this.settle();
  }

  /** Everything works again, so everything typed must reach the server. */
  private async settle(): Promise<void> {
    this.log.push('everything works again');
    const { server } = this;
    this.isBad = false;
    server.isSignedIn = true;
    if (!server.isOpen) {
      for (const tab of tabs) tab.dispatch('focus');
      await this.pass(60_000);
      return;
    }
    server.closesAt = null;
    // By itself, unless it waits for the person. What is still on its way can
    // take a while, and so can the next try.
    await this.pass(120_000);
    for (const { store, page } of tabs) {
      const state = store?.getState();
      if (!state || state.block || state.formChanged || state.clashes) continue;
      expect(saveLabel(state).text, `${page} by itself`).toBe('Saved');
    }
    for (let round = 0; round < 4; round += 1) {
      for (const tab of tabs) {
        if (!tab.store) this.open(tab);
        else tab.dispatch('focus');
      }
      await this.pass(60_000);
      for (const tab of tabs) {
        const { formChanged, clashes } = tab.store!.getState();
        if (formChanged) {
          tab.leave();
          this.open(tab);
        } else if (clashes) this.resolve(tab);
        await this.pass(10_000);
      }
    }
    for (const tab of tabs) {
      const state = tab.store!.getState();
      expect(saveLabel(state).text, `${tab.page} in the end`).toBe('Saved');
    }
    for (const [word, key] of this.words) {
      expect(
        wordsIn(server.now.answers, key).includes(word),
        `${word} in ${key} never reached the server`,
      ).toBe(true);
    }
  }
}

test('keeps every promise, whatever happens in whatever order', async () => {
  const seeds =
    ONLY === null ? Array.from({ length: RUNS }, (_, i) => i) : [ONLY];
  for (const seed of seeds) {
    const run = new Run(seed);
    try {
      await run.play();
    } catch (error) {
      if (ONLY !== null) console.log(run.log.join('\n'));
      throw new Error(`Seed ${seed}: ${(error as Error).message}`, {
        cause: error,
      });
    }
    vi.clearAllTimers();
  }
}, 30_000 + RUNS * 50);
