import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MyReview } from '@/lib/portal/data/review';

import type { Changes } from './draft';
import {
  createReviewStore,
  pickNewest,
  type ReviewEntry,
  type ReviewTarget,
} from './review-store';

const TARGET: ReviewTarget = {
  userId: 'officer',
  applicationId: 'applicant',
  round: 'application',
};

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 4) });
});

afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const later = (ms: number) =>
  new Promise<void>((resolve) => void setTimeout(resolve, ms));

// ─── A server with the rules of `saveReview`, and the network in front of it ─

type Body = Changes & {
  account: string;
  basedOn: string | null;
  edit: { page: string; number: number };
};

/** What happens to one request. Times in milliseconds. */
type Trip = {
  /** Null: it never arrives. */
  arrives?: number | null;
  /** After it arrived. Null: the answer is lost. */
  answers?: number | null;
  /** An answer other than what the server would say. Nothing is stored. */
  status?: number;
};

function createServer() {
  let review: MyReview | null = null;
  let lastEdit: Body['edit'] | null = null;
  const requests: Body[] = [];
  /** Every version there was, with the tab it came from. */
  const versions: (MyReview & { tab: string })[] = [];

  function save(body: Body, tab: string): { status: number; review: MyReview } {
    if (review && lastEdit) {
      if (lastEdit.page === body.edit.page) {
        if (body.edit.number <= lastEdit.number) return { status: 200, review };
      } else if (body.basedOn !== review.updatedAt) {
        return { status: 409, review };
      }
    }
    const last = review ? Date.parse(review.updatedAt) : 0;
    lastEdit = body.edit;
    review = {
      score: body.score === undefined ? (review?.score ?? null) : body.score,
      notes: (body.notes ?? review?.notes ?? '').trim(),
      updatedAt: new Date(Math.max(Date.now(), last + 1)).toISOString(),
    };
    versions.push({ ...review, tab });
    return { status: 200, review };
  }

  return {
    requests,
    versions,
    get review() {
      return review;
    },
    /** As another device would. */
    saveElsewhere(changes: Changes): void {
      const body = {
        ...changes,
        account: TARGET.userId,
        basedOn: review?.updatedAt ?? null,
        edit: { page: crypto.randomUUID(), number: 1 },
      };
      save(body, 'elsewhere');
    },
    receive(body: Body, tab: string, status?: number): Response {
      if (status) {
        return Response.json({ error: 'refused' }, { status });
      }
      const answer = save(body, tab);
      return Response.json(
        { review: answer.review },
        { status: answer.status },
      );
    },
  };
}

type Server = ReturnType<typeof createServer>;

function createStorage(from: Record<string, string> = {}): Storage {
  // `Object.keys` has to list the entries, as it does for the real one.
  const entries: Record<string, string> = Object.create({
    getItem: (key: string) => entries[key] ?? null,
    setItem: (key: string, value: string) => void (entries[key] = value),
    removeItem: (key: string) => void delete entries[key],
  }) as Record<string, string>;
  return Object.assign(entries, from) as unknown as Storage;
}

/** One browser tab: its storage, and the page that is open in it now. */
class Tab {
  readonly storage: Storage;
  /** What happens to the next requests; after these, or by default, they work. */
  trips: Trip[] = [];
  nextTrip = (): Trip => this.trips.shift() ?? {};
  store!: ReturnType<typeof createReviewStore>;
  /** What the server put in the page. */
  props: MyReview | null = null;
  private closePage = () => {};

  constructor(
    readonly server: Server,
    readonly name = 'tab',
    storage: Record<string, string> = {},
  ) {
    this.storage = createStorage(storage);
    this.open(server.review);
  }

  private open(props: MyReview | null): void {
    let isOpen = true;
    this.closePage = () => {
      isOpen = false;
    };
    this.props = props;
    this.store = createReviewStore({
      getStorage: () => {
        if (!isOpen) throw new Error('This page is gone');
        return this.storage;
      },
      fetch: (_url, init) =>
        isOpen ? this.request(init) : new Promise(() => {}),
    });
    this.store.restoreDrafts(TARGET.userId);
  }

  private async request(init?: RequestInit): Promise<Response> {
    const body = JSON.parse(String(init?.body)) as Body;
    this.server.requests.push(body);
    const { arrives = 0, answers = 0, status } = this.nextTrip();
    return new Promise((resolve, reject) => {
      // The server may still get what the page has given up on.
      init?.signal?.addEventListener('abort', () =>
        reject(new Error('Aborted')),
      );
      if (arrives === null) return;
      void later(arrives).then(async () => {
        const response = this.server.receive(body, this.name, status);
        if (answers === null) return;
        await later(answers);
        resolve(response);
      });
    });
  }

  get shown(): ReviewEntry {
    return pickNewest(this.store.getLocal(TARGET), this.props);
  }

  edit(changes: Changes): void {
    this.store.edit(TARGET, this.props, changes);
  }

  /** What `router.refresh()` brings. */
  refresh(): void {
    this.props = this.server.review;
  }

  /** `props`: the page can come from before the saves this reload causes. */
  reload(props = this.server.review): void {
    this.store.flushAll(true);
    this.closePage();
    this.open(props);
  }

  duplicate(): Tab {
    return new Tab(this.server, 'copy', { ...this.storage });
  }

  drafts(): string[] {
    return Object.keys(this.storage).filter((key) =>
      key.startsWith('bai-review:'),
    );
  }
}

/** Longer than a request and the longest pause between two tries. */
const LONG = 60_000;

describe('saving', () => {
  it('saves a score at once and notes after a pause', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.edit({ score: 4 });
    await wait(10);
    expect(server.review?.score).toBe(4);
    tab.edit({ notes: 'Go' });
    await wait(300);
    tab.edit({ notes: 'Good' });
    await wait(300);
    expect(tab.shown.status).toBe('unsaved');
    expect(tab.drafts()).toHaveLength(1);
    await wait(LONG);
    expect(server.review).toMatchObject({ score: 4, notes: 'Good' });
    expect(tab.shown.status).toBe('saved');
    expect(tab.drafts()).toEqual([]);
    expect(server.requests).toHaveLength(2);
  });

  it('sends what was typed during a save, after it', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.trips = [{ answers: 3000 }];
    tab.edit({ notes: 'One' });
    await wait(1000);
    tab.edit({ notes: 'One two' });
    await wait(1000);
    expect(server.requests).toHaveLength(1);
    expect(tab.shown).toMatchObject({ notes: 'One two', status: 'saving' });
    await wait(LONG);
    expect(server.review?.notes).toBe('One two');
    expect(tab.shown).toMatchObject({ notes: 'One two', status: 'saved' });
  });

  it('tries again when the answer was lost, and stores it once', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.trips = [{ answers: null }];
    tab.edit({ score: 3, notes: 'Text' });
    await wait(16_000);
    expect(server.review?.notes).toBe('Text');
    expect(tab.shown).toMatchObject({ status: 'failed' });
    expect(tab.store.getAttention()).toMatchObject([{ kind: 'unsaved' }]);
    await wait(LONG);
    expect(tab.shown).toMatchObject({ status: 'saved', isMerged: false });
    expect(tab.store.getAttention()).toEqual([]);
    expect(server.requests).toHaveLength(2);
  });

  it('saves a removed text again when the text may have been stored', async () => {
    const server = createServer();
    server.saveElsewhere({ notes: 'Base' });
    const tab = new Tab(server);
    tab.trips = [{ answers: null }];
    tab.edit({ notes: 'Base, regretted' });
    await wait(1000);
    tab.edit({ notes: 'Base' });
    expect(tab.shown.status).not.toBe('saved');
    await wait(LONG);
    expect(server.review?.notes).toBe('Base');
    expect(tab.shown.status).toBe('saved');
  });

  it('is not stuck on a failure that a newer save has overtaken', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.trips = [{ arrives: null }, {}];
    tab.edit({ notes: 'One' });
    await wait(1000);
    tab.edit({ notes: 'One two' });
    // The tab was hidden, so this one didn't wait for the first.
    tab.store.flushAll(true);
    await wait(1000);
    expect(server.review?.notes).toBe('One two');
    await wait(LONG);
    expect(tab.shown).toMatchObject({ status: 'saved', problem: null });
    expect(tab.store.getAttention()).toEqual([]);
    expect(tab.store.hasUnsaved()).toBe(false);
    expect(server.requests).toHaveLength(2);
  });

  it('still tries newer text after a save was refused for good', async () => {
    const tab = new Tab(createServer());
    tab.trips = [{ arrives: 3000, status: 400 }, {}];
    tab.edit({ notes: 'One' });
    await wait(1000);
    tab.edit({ notes: 'One two' });
    await wait(LONG);
    expect(tab.shown).toMatchObject({ status: 'saved', notes: 'One two' });
  });

  it('does not repeat what will be refused again, until signed in again', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.trips = [{ status: 401 }];
    tab.edit({ notes: 'Text' });
    await wait(LONG);
    expect(tab.shown.problem).toMatch(/signed out/);
    expect(server.requests).toHaveLength(1);
    tab.store.restoreDrafts(TARGET.userId);
    await wait(LONG);
    expect(server.review?.notes).toBe('Text');
    expect(tab.shown.status).toBe('saved');
  });
});

describe('two pages', () => {
  it('keeps both notes and says so', async () => {
    const server = createServer();
    const tab = new Tab(server);
    server.saveElsewhere({ notes: 'Theirs' });
    tab.edit({ notes: 'Mine' });
    await wait(LONG);
    expect(server.review?.notes).toBe('Mine\n\nTheirs');
    expect(tab.shown).toMatchObject({ status: 'saved', isMerged: true });
    expect(tab.store.getAttention()).toMatchObject([{ kind: 'check' }]);
    tab.store.acknowledgeMerge(TARGET);
    expect(tab.store.getAttention()).toEqual([]);
  });

  it('can still say so after a third version came with the page', async () => {
    const server = createServer();
    const tab = new Tab(server);
    server.saveElsewhere({ notes: 'Theirs' });
    tab.edit({ notes: 'Mine' });
    await wait(LONG);
    server.saveElsewhere({ notes: 'Third' });
    tab.refresh();
    expect(tab.shown).toMatchObject({ notes: 'Third', isMerged: true });
    tab.store.acknowledgeMerge(TARGET);
    expect(tab.shown).toMatchObject({ notes: 'Third', isMerged: false });
  });

  it('sends neither score until the officer chooses', async () => {
    const server = createServer();
    const tab = new Tab(server);
    server.saveElsewhere({ score: 2 });
    tab.edit({ score: 5 });
    await wait(LONG);
    expect(server.review?.score).toBe(2);
    expect(tab.shown).toMatchObject({
      status: 'choose',
      score: 5,
      otherScore: 2,
    });
    tab.edit({ score: 5 });
    await wait(LONG);
    expect(server.review?.score).toBe(5);
    expect(tab.shown.status).toBe('saved');
    expect(tab.shown.otherScore).toBeUndefined();
  });

  it('needs no save when the officer takes the other score', async () => {
    const server = createServer();
    const tab = new Tab(server);
    server.saveElsewhere({ score: 2 });
    tab.edit({ score: 5 });
    await wait(LONG);
    tab.edit({ score: 2 });
    expect(tab.shown.status).toBe('saved');
    expect(server.review?.score).toBe(2);
  });

  it.each([false, true])(
    'saves a choice made while only the notes were on their way (page hidden: %s)',
    async (isHidden) => {
      const server = createServer();
      const tab = new Tab(server);
      server.saveElsewhere({ score: 2, notes: 'Theirs' });
      // The first is refused; the second has the merged notes and no score.
      tab.trips = [{}, { answers: 3000 }];
      tab.edit({ score: 5, notes: 'Mine' });
      await wait(1000);
      expect(server.requests.at(-1)).not.toHaveProperty('score');
      expect(tab.shown).toMatchObject({ isSending: true, otherScore: 2 });

      tab.edit({ score: 5 });
      if (isHidden) tab.store.flushAll(true);
      await wait(LONG);
      expect(server.review).toMatchObject({
        score: 5,
        notes: 'Mine\n\nTheirs',
      });
      expect(tab.shown.status).toBe('saved');
    },
  );

  it('makes one text of what a copied tab and the first one typed', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.edit({ notes: 'Good' });
    const copy = tab.duplicate();
    tab.edit({ notes: 'Good fit' });
    await wait(LONG);
    expect(server.review?.notes).toBe('Good fit');
    copy.refresh();
    expect(copy.shown).toMatchObject({ notes: 'Good fit', status: 'saved' });
  });
});

describe('a reload', () => {
  it('saves what was left behind', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.nextTrip = () => ({ arrives: null });
    tab.edit({ notes: 'Text' });
    await wait(LONG);
    tab.reload();
    expect(tab.shown.notes).toBe('Text');
    tab.nextTrip = () => ({});
    await wait(LONG);
    expect(server.review?.notes).toBe('Text');
    expect(tab.shown.status).toBe('saved');
  });

  it('does not bring back deleted text after many lost answers', async () => {
    const server = createServer();
    server.saveElsewhere({ notes: 'Base' });
    const tab = new Tab(server);
    // The first is stored without an answer; the rest get nowhere.
    tab.trips = [{ answers: null }];
    tab.edit({ notes: 'Base, regretted' });
    await wait(1000);
    tab.nextTrip = () => ({ arrives: null });
    for (const notes of ['A', 'B', 'C', 'D', 'E', 'Final']) {
      tab.edit({ notes });
      await wait(LONG);
    }
    tab.reload();
    tab.nextTrip = () => ({});
    await wait(LONG);
    expect(server.review?.notes).toBe('Final');
    expect(tab.shown).toMatchObject({ status: 'saved', isMerged: false });
  });

  it('knows when the page is older than its own last save', async () => {
    const server = createServer();
    const tab = new Tab(server);
    const before = server.review;
    // The computer's clock doesn't matter, only the server's versions do.
    tab.edit({ notes: 'Text' });
    await wait(1000);
    expect(tab.store.findMissedSave(TARGET, before)).toBeNull();

    tab.reload(before);
    const savedAt = server.review?.updatedAt;
    expect(tab.store.findMissedSave(TARGET, tab.props)).toBe(savedAt);
    tab.refresh();
    expect(tab.store.findMissedSave(TARGET, tab.props)).toBeNull();
    // Another review of this officer's is not concerned.
    expect(
      tab.store.findMissedSave({ ...TARGET, round: 'finalRound' }, null),
    ).toBeNull();
  });

  it('drops a draft after a day', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.nextTrip = () => ({ arrives: null });
    tab.edit({ notes: 'Old' });
    await wait(1000);
    const left = { ...tab.storage } as unknown as Record<string, string>;
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    const next = new Tab(server, 'next', left);
    expect(next.shown.notes).toBe('');
    expect(next.drafts()).toEqual([]);
  });
});

describe('signing out', () => {
  it('waits for the saves, then forgets everything', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.trips = [{ answers: 2000 }];
    tab.edit({ notes: 'Text' });
    const isSaved = tab.store.saveDrafts(TARGET.userId);
    await wait(2000);
    await expect(isSaved).resolves.toBe(true);
    tab.store.forgetDrafts(TARGET.userId);
    expect(tab.store.getLocal(TARGET)).toBeNull();
    expect(Object.keys(tab.storage)).toEqual([]);
  });

  it('keeps what it could not save, until it is to be forgotten', async () => {
    const server = createServer();
    const tab = new Tab(server);
    tab.nextTrip = () => ({ arrives: null });
    tab.edit({ notes: 'Text' });
    const isSaved = tab.store.saveDrafts(TARGET.userId);
    await wait(5000);
    await expect(isSaved).resolves.toBe(false);
    expect(tab.drafts()).toHaveLength(1);

    tab.store.forgetDrafts(TARGET.userId);
    await wait(LONG);
    expect(Object.keys(tab.storage)).toEqual([]);
    expect(tab.store.hasUnsaved()).toBe(false);
    expect(server.requests).toHaveLength(1);
  });

  it('is not held up, but not silent either, by a score to choose', async () => {
    const server = createServer();
    const tab = new Tab(server);
    server.saveElsewhere({ score: 2 });
    tab.edit({ score: 5 });
    await wait(LONG);
    const isSaved = tab.store.saveDrafts(TARGET.userId);
    await wait(0);
    await expect(isSaved).resolves.toBe(false);
  });
});

describe('what needs attention', () => {
  it('names the round, and knows which one is on screen', async () => {
    const tab = new Tab(createServer());
    const other: ReviewTarget = { ...TARGET, round: 'finalRound' };
    tab.nextTrip = () => ({ status: 403 });
    tab.edit({ score: 1 });
    tab.store.edit(other, null, { score: 2 });
    const end = tab.store.showOnScreen(TARGET);
    await wait(LONG);
    expect(tab.store.getAttention()).toMatchObject([
      { target: TARGET, isOnScreen: true },
      { target: other, isOnScreen: false },
    ]);
    // The next page says what is on screen before this one is gone.
    const endOther = tab.store.showOnScreen(other);
    end();
    expect(tab.store.getAttention()).toMatchObject([
      { isOnScreen: false },
      { isOnScreen: true },
    ]);
    endOther();
  });
});

// ─── Anything, in any order ──────────────────────────────────────────────────

/** Random numbers that are the same every time (mulberry32). */
function createRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  return {
    chance: (probability: number) => next() < probability,
    below: (limit: number) => Math.floor(next() * limit),
    pick: <T>(from: T[]): T => from[Math.floor(next() * from.length)] as T,
  };
}

/** Every piece of text the officer typed is one of these words. */
const wordsIn = (notes: string) => notes.match(/w\d+/g) ?? [];

async function runAtRandom(seed: number, tabCount: number): Promise<void> {
  const random = createRandom(seed);
  const server = createServer();
  const tabs = Array.from(
    { length: tabCount },
    (_, index) => new Tab(server, `tab ${index}`),
  );
  const removed = new Set<string>();
  const typed: string[] = [];
  const steps: string[] = [];

  let isBadNetwork = true;
  for (const tab of tabs) {
    tab.nextTrip = () => {
      if (!isBadNetwork) return {};
      const delay = () =>
        random.chance(0.1) ? null : random.pick([0, 50, 2000, 20_000]);
      const isBroken = random.chance(0.1);
      return {
        arrives: delay(),
        answers: delay(),
        ...(isBroken ? { status: 500 } : {}),
      };
    };
  }

  const check = () => {
    const context = `Seed ${seed}, ${tabCount} tabs: ${steps.slice(-8).join(', ')}`;
    const everywhere = [
      server.review?.notes ?? '',
      ...tabs.map((tab) => tab.shown.notes),
    ].flatMap(wordsIn);
    for (const word of typed) {
      if (removed.has(word)) continue;
      expect(everywhere, `${word} is lost. ${context}`).toContain(word);
    }
    for (const tab of tabs) {
      const { status, savedAt, score, notes } = tab.shown;
      if (status !== 'saved') continue;
      const version = server.versions.find((one) => one.updatedAt === savedAt);
      const isShown = (one?: MyReview) =>
        (one?.score ?? null) === score && (one?.notes ?? '') === notes.trim();
      expect(isShown(version), `${tab.name} isn’t saved. ${context}`).toBe(
        true,
      );
      // Another tab may have saved since. This one can't have stored something
      // else without knowing.
      const missed = server.versions.filter(
        (one) =>
          one.tab === tab.name &&
          one.updatedAt > (savedAt ?? '') &&
          !isShown(one),
      );
      expect(missed, `${tab.name} missed a save. ${context}`).toEqual([]);
    }
  };

  const steppers: Record<string, (tab: Tab) => void> = {
    type(tab) {
      // All of one length: a text that begins with another one replaces it.
      const word = `w${100 + typed.length}`;
      typed.push(word);
      const { notes } = tab.shown;
      const [before, after] = random.pick([
        [notes, ''],
        ['', notes],
      ]);
      const space = random.pick([' ', '\n', '\n\n']);
      tab.edit({ notes: `${before}${space}${word}${space}${after}` });
    },
    remove(tab) {
      const word = random.pick(wordsIn(tab.shown.notes));
      if (!word) return;
      removed.add(word);
      tab.edit({ notes: tab.shown.notes.replaceAll(word, '') });
    },
    score: (tab) => tab.edit({ score: random.pick([null, 1, 2, 3, 4, 5]) }),
    hide: (tab) => tab.store.flushAll(true),
    blur: (tab) => tab.store.flush(TARGET),
    acknowledge: (tab) => tab.store.acknowledgeMerge(TARGET),
    refresh(tab) {
      if (!tab.store.hasUnsaved()) tab.refresh();
    },
    reload(tab) {
      tab.reload();
      if (tab.store.findMissedSave(TARGET, tab.props)) tab.refresh();
    },
  };
  const names = [
    ...Object.keys(steppers),
    ...['type', 'type', 'type', 'remove', 'score'],
  ];

  for (let step = 0; step < 40; step += 1) {
    const name = random.pick(names);
    const tab = random.pick(tabs);
    steps.push(`${tab.name} ${name}`);
    steppers[name]?.(tab);
    check();
    const pause = random.pick([0, 0, 100, 800, 3000, 20_000]);
    steps.push(`wait ${pause}`);
    await wait(pause);
    check();
  }

  // The connection is back. One tab after the other, everything gets saved.
  isBadNetwork = false;
  // A choice in one tab can bring up another in the next.
  for (const tab of Array.from({ length: tabCount + 1 }, () => tabs).flat()) {
    await wait(LONG);
    if (tab.shown.status === 'choose') tab.edit({ score: tab.shown.score });
    await wait(LONG);
    check();
    if (tabCount === 1) {
      expect(tab.shown.isMerged, `merged with itself, seed ${seed}`).toBe(
        false,
      );
      const left = wordsIn(tab.shown.notes);
      expect(left.filter((word) => removed.has(word))).toEqual([]);
    }
  }
  for (const tab of tabs) {
    expect(tab.store.hasUnsaved(), `seed ${seed}`).toBe(false);
    tab.refresh();
    expect(tab.shown).toMatchObject({
      status: 'saved',
      score: server.review?.score ?? null,
      savedAt: server.review?.updatedAt ?? null,
    });
  }
}

describe('any order of typing, scoring, lost answers and reloads', () => {
  it.each([
    [1, 300],
    [2, 300],
    [3, 100],
  ])(
    'loses nothing and never says saved too early (tabs: %i, runs: %i)',
    async (tabCount, runs) => {
      for (let seed = 1; seed <= runs; seed += 1) {
        vi.clearAllTimers();
        await runAtRandom(seed, tabCount);
      }
    },
    60_000,
  );
});
