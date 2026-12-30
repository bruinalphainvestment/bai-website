/**
 * This officer's unsaved and just-saved reviews, for as long as the tab is
 * open. It lives outside React so that a save outlives the page that started
 * it, and so that going back shows what was typed, not an older server copy.
 *
 * What the server hasn't confirmed is also in sessionStorage, see
 * `draft-storage.ts`. How two versions become one is in `draft.ts`.
 */
import {
  applyEdit,
  changesToSend,
  confirmSave,
  draftFrom,
  hasChanges,
  MAX_NOTES,
  mustChooseScore,
  rebase,
  type Content,
  type Draft,
} from './draft';
import {
  keyOf,
  readDrafts,
  readLastSavedAt,
  removeDraft,
  writeDraft,
  writeLastSavedAt,
  type ReviewTarget,
  type StoredDraft,
} from './draft-storage';
import type { MyReview } from './load';

export type { ReviewTarget } from './draft-storage';

export type ReviewEntry = Content & {
  /** `choose`: all that is left is a score the officer has to pick. */
  status: 'saved' | 'unsaved' | 'saving' | 'failed' | 'choose';
  /** Why the last save failed, for the officer. Stays until one works. */
  problem: string | null;
  isSending: boolean;
  /** `updatedAt` of the stored review; null when there is none. */
  savedAt: string | null;
  /** The score given on another page. Undefined when there is nothing to choose. */
  otherScore?: number | null;
  /** The notes hold two versions. */
  isMerged: boolean;
};

type StoredReview = StoredDraft & {
  entry: ReviewEntry;
  problem: string | null;
  timer?: ReturnType<typeof setTimeout>;
  /** Saves on their way. More than one only when the page was being closed. */
  inFlight: number;
  /** Failures in a row. */
  failures: number;
};

/** A review on some other page that the officer should know about. */
export type Attention = {
  target: ReviewTarget;
  /** `check`: saved or not, two versions met and the officer should look. */
  kind: 'unsaved' | 'check';
};

const NOTES_DELAY_MS = 700;
const TIMEOUT_MS = 15_000;
const MAX_RETRY_MS = 30_000;
const LEAVE_TIMEOUT_MS = 5000;

const reviews = new Map<string, StoredReview>();
const listeners = new Set<() => void>();
/** The newest `updatedAt` this page has had back. */
let lastSavedAt: string | null = null;
let attention: Attention[] = [];

/** The server tells this page's own saves apart from another page's with these. */
let pageId: string | null = null;
let editNumber = 0;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function toEntry(
  draft: Draft,
  problem: string | null = null,
  inFlight = 0,
): ReviewEntry {
  const isWaiting = Object.keys(changesToSend(draft)).length > 0;
  return {
    ...draft.content,
    status: problem
      ? 'failed'
      : inFlight > 0
        ? 'saving'
        : isWaiting
          ? 'unsaved'
          : mustChooseScore(draft)
            ? 'choose'
            : 'saved',
    problem,
    isSending: inFlight > 0,
    savedAt: draft.base?.updatedAt ?? null,
    otherScore: draft.otherScore,
    isMerged: draft.isMerged,
  };
}

/** After every change to `review`: keeps its stored copy and the screen in step. */
function update(review: StoredReview): void {
  const { target, draft, editedAt, problem, inFlight } = review;
  review.entry = toEntry(draft, problem, inFlight);
  if (hasChanges(draft)) writeDraft({ target, draft, editedAt });
  else removeDraft(target);
  notify();
}

function notify(): void {
  attention = [...reviews.values()].flatMap(
    ({ target, entry }): Attention[] => {
      if (entry.problem) return [{ target, kind: 'unsaved' }];
      return entry.otherScore !== undefined || entry.isMerged
        ? [{ target, kind: 'check' }]
        : [];
    },
  );
  for (const listener of listeners) listener();
}

// ─── What the pages read ─────────────────────────────────────────────────────

export function getLocal(target: ReviewTarget): ReviewEntry | null {
  return reviews.get(keyOf(target))?.entry ?? null;
}

/** The newest version: this tab's, unless another page has saved since. */
export function pickNewest(
  local: ReviewEntry | null,
  server: MyReview | null,
): ReviewEntry {
  const isOlder =
    local?.status === 'saved' &&
    server !== null &&
    server.updatedAt > (local.savedAt ?? '');
  return local && !isOlder ? local : toEntry(draftFrom(server));
}

/** A new array only when something changed. */
export function getAttention(): Attention[] {
  return attention;
}

/**
 * Whether this tab has saved something since the server made a page. A reload
 * can overtake the save it causes, and Back can show an older copy.
 */
export function hasSavedSince(loadedAt: string): boolean {
  return (lastSavedAt ?? readLastSavedAt() ?? '') > loadedAt;
}

/**
 * Whether anything isn't confirmed by the server. While that is so, don't
 * refresh the page: a session that has ended would send the officer away.
 */
export function hasUnsaved(): boolean {
  return [...reviews.values()].some(
    ({ draft, inFlight }) => inFlight > 0 || hasChanges(draft),
  );
}

// ─── Changing a review ───────────────────────────────────────────────────────

/** Changes the review on screen and saves it: a score at once, notes after a pause. */
export function edit(
  target: ReviewTarget,
  server: MyReview | null,
  patch: Partial<Content>,
): void {
  const key = keyOf(target);
  const known = reviews.get(key);
  const isCurrent = known && pickNewest(known.entry, server) === known.entry;
  const draft = applyEdit(isCurrent ? known.draft : draftFrom(server), patch);
  const review: StoredReview = known ?? {
    target,
    draft,
    editedAt: 0,
    entry: toEntry(draft),
    problem: null,
    inFlight: 0,
    failures: 0,
  };
  review.draft = draft;
  review.editedAt = Date.now();
  review.problem = null;
  reviews.set(key, review);
  update(review);
  schedule(review, 'score' in patch ? 0 : NOTES_DELAY_MS);
}

/** The officer has seen that the notes hold two versions. */
export function acknowledgeMerge(target: ReviewTarget): void {
  const review = reviews.get(keyOf(target));
  if (!review) return;
  review.draft = { ...review.draft, isMerged: false };
  update(review);
}

// ─── Saving ──────────────────────────────────────────────────────────────────

function schedule(review: StoredReview, delay: number): void {
  clearTimeout(review.timer);
  review.timer = setTimeout(() => void save(review), delay);
}

/** `isLastChance` is for a page being closed: it doesn't wait for the save before it. */
async function save(review: StoredReview, isLastChance = false): Promise<void> {
  clearTimeout(review.timer);
  const changes = changesToSend(review.draft);
  if (Object.keys(changes).length === 0) return;

  const { content } = review.draft;
  if (review.inFlight > 0) {
    // The save in flight looks for newer text when it finishes.
    if (!isLastChance) return;
    const last = review.draft.sent.at(-1);
    if (last?.score === content.score && last.notes === content.notes) return;
  }
  if (content.notes.length > MAX_NOTES) {
    review.problem = 'These notes are too long to save. Shorten them.';
    update(review);
    return;
  }

  const sent = { ...content };
  review.draft = {
    ...review.draft,
    sent: [...review.draft.sent.slice(-3), sent],
  };
  review.inFlight += 1;
  update(review);
  const result = await send(review.target, {
    ...changes,
    basedOn: review.draft.base?.updatedAt ?? null,
  });
  review.inFlight -= 1;
  // Forgotten while it was on its way, so it must not be stored again.
  if (reviews.get(keyOf(review.target)) !== review) return;

  if (result.type === 'failed') {
    review.failures += 1;
    review.problem = result.problem;
    update(review);
    if (result.canRetry) {
      schedule(review, Math.min(2000 * 2 ** review.failures, MAX_RETRY_MS));
    }
    return;
  }

  const { stored } = result;
  const base = review.draft.base?.updatedAt ?? '';
  review.failures = 0;
  review.problem = null;
  if (result.type === 'saved') {
    review.draft = confirmSave(review.draft, sent, stored);
    if (stored.updatedAt > (lastSavedAt ?? '')) {
      lastSavedAt = stored.updatedAt;
      writeLastSavedAt(lastSavedAt);
    }
  } else if (stored.updatedAt > base) {
    review.draft = rebase(review.draft, stored);
  }
  update(review);
  // Newer text, or a conflict that is now settled. An answer that brought
  // nothing new waits, so it can't go round and round.
  schedule(review, stored.updatedAt > base ? 0 : 2000);
}

type SendResult =
  /** `conflict`: another page saved since, so nothing was written. */
  | { type: 'saved' | 'conflict'; stored: MyReview }
  | { type: 'failed'; problem: string; canRetry: boolean };

const failed = (problem: string, canRetry = false): SendResult => ({
  type: 'failed',
  problem,
  canRetry,
});

async function send(
  { userId, applicationId, round }: ReviewTarget,
  changes: Partial<Content> & { basedOn: string | null },
): Promise<SendResult> {
  pageId ??= crypto.randomUUID();
  editNumber += 1;
  try {
    const response = await fetch(`/review/${applicationId}/my-review`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account: userId,
        round,
        ...changes,
        edit: { page: pageId, number: editNumber },
      }),
      // Finishes even when the tab closes.
      keepalive: true,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { status } = response;
    if (response.ok || status === 409) {
      const body = (await response.json()) as {
        error?: string;
        review?: MyReview;
      };
      if (body.review) {
        return {
          type: response.ok ? 'saved' : 'conflict',
          stored: body.review,
        };
      }
      return failed(
        'Someone else is signed in now. Sign back in to your own account in this tab to save it.',
      );
    }
    if (status === 401) {
      return failed(
        'You are signed out. Sign in again in this tab to save it.',
      );
    }
    if (status < 500 && status !== 408 && status !== 429) {
      return failed(
        'You may no longer have access, or this application is gone. Copy your notes before you leave.',
      );
    }
    return failed('Something went wrong on our side. Trying again soon.', true);
  } catch {
    return failed('No connection. Trying again soon.', true);
  }
}

/** Saves this review now, if it needs it. */
export function flush(target: ReviewTarget): void {
  const review = reviews.get(keyOf(target));
  if (review) void save(review);
}

function flushAll(isLastChance = false): void {
  for (const review of reviews.values()) void save(review, isLastChance);
}

// ─── The page around it ──────────────────────────────────────────────────────

/** Picks up what a reload, or a session that ended, left behind, and saves it. */
export function restoreDrafts(userId: string): void {
  for (const stored of readDrafts(userId)) {
    const key = keyOf(stored.target);
    if (reviews.has(key)) continue;
    const review: StoredReview = {
      ...stored,
      entry: toEntry(stored.draft),
      problem: null,
      inFlight: 0,
      failures: 0,
    };
    reviews.set(key, review);
    schedule(review, 0);
  }
  // Signed in again without a reload: try what failed before.
  for (const review of reviews.values()) {
    if (review.target.userId === userId && review.problem) schedule(review, 0);
  }
  notify();
}

/** Saves when the page is hidden, and warns before closing one with unsaved work. */
export function watchPage(): () => void {
  const onHide = () => {
    if (document.visibilityState === 'hidden') flushAll(true);
  };
  const onPageHide = () => flushAll(true);
  const onOnline = () => flushAll();
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!hasUnsaved()) return;
    event.preventDefault();
    // For the officer who decides to stay.
    flushAll();
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('online', onOnline);
  window.addEventListener('beforeunload', onBeforeUnload);
  return () => {
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}

function reviewsOf(userId: string): StoredReview[] {
  return [...reviews.values()].filter(({ target }) => target.userId === userId);
}

/**
 * Before signing out: saves everything of this officer's, also what an earlier
 * page left in this tab, so it works on any page. False when something still
 * isn't saved after a few seconds, or waits for the officer to choose.
 */
export async function saveDrafts(userId: string): Promise<boolean> {
  restoreDrafts(userId);
  const mine = reviewsOf(userId);
  const isSettled = () =>
    mine.every(
      ({ entry }) =>
        !entry.isSending && !['unsaved', 'saving'].includes(entry.status),
    );
  for (const review of mine) void save(review);

  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(finish, LEAVE_TIMEOUT_MS);
    const unsubscribe = subscribe(() => isSettled() && finish());
    if (isSettled()) finish();
  });

  return !mine.some(({ draft }) => hasChanges(draft));
}

/** After signing out: drops this officer's reviews from memory and storage. */
export function forgetDrafts(userId: string): void {
  for (const { target } of readDrafts(userId)) removeDraft(target);
  for (const review of reviewsOf(userId)) {
    clearTimeout(review.timer);
    reviews.delete(keyOf(review.target));
  }
  notify();
}
