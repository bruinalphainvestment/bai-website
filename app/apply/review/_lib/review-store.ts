/**
 * This officer's unsaved and just-saved reviews, for as long as the tab is
 * open. It lives outside React so that a save outlives the page that started
 * it, and so that going back shows what was typed, not an older server copy.
 *
 * What the server hasn't confirmed is also in sessionStorage, see
 * `draft-storage.ts`. What counts as saved, and how two versions become one, is
 * in `draft.ts`.
 */
import type { MyReview } from '@/lib/portal/data/review';
import { MAX_NOTES } from '@/lib/portal/types';

import {
  applyEdit,
  changesToSend,
  confirmSave,
  draftFrom,
  hasChanges,
  isSameChange,
  rebase,
  recordSend,
  type Changes,
  type Content,
  type Draft,
} from './draft';
import {
  createDraftStorage,
  keyOf,
  type ReviewTarget,
  type StoredDraft,
} from './draft-storage';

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
  inFlight: Changes[];
  /** Failures in a row. */
  failures: number;
};

/** A review the officer should know about, wherever they are. */
export type Attention = {
  target: ReviewTarget;
  /** `check`: saved or not, two versions met and the officer should look. */
  kind: 'unsaved' | 'check';
  /** The officer is looking at it, and it says so itself. */
  isOnScreen: boolean;
};

const NOTES_DELAY_MS = 700;
const TIMEOUT_MS = 15_000;
const MAX_RETRY_MS = 30_000;
const LEAVE_TIMEOUT_MS = 5000;

function hasSomethingToSend(draft: Draft): boolean {
  return Object.keys(changesToSend(draft)).length > 0;
}

function toEntry(
  draft: Draft,
  problem: string | null = null,
  isSending = false,
): ReviewEntry {
  const settled = draft.isScoreOpen ? 'choose' : 'saved';
  const waiting = hasSomethingToSend(draft) ? 'unsaved' : settled;
  return {
    ...draft.content,
    status: problem ? 'failed' : isSending ? 'saving' : waiting,
    problem,
    isSending,
    savedAt: draft.base?.updatedAt ?? null,
    ...(draft.isScoreOpen ? { otherScore: draft.base?.score ?? null } : {}),
    isMerged: draft.isMerged,
  };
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
  if (local && !isOlder) return local;
  // Until the officer has said they saw two versions, a third changes nothing.
  return {
    ...toEntry(draftFrom(server)),
    isMerged: local?.isMerged ?? false,
  };
}

/** What a page's store needs from the browser. */
export type Browser = {
  getStorage: () => Storage;
  fetch: typeof fetch;
};

export function createReviewStore(browser: Browser) {
  const storage = createDraftStorage(browser.getStorage);
  const reviews = new Map<string, StoredReview>();
  const listeners = new Set<() => void>();
  let attention: Attention[] = [];
  let onScreen: string | null = null;

  /** The server tells this page's own saves apart from another page's with these. */
  let pageId: string | null = null;
  let editNumber = 0;

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function notify(): void {
    attention = [...reviews].flatMap(([key, { target, entry }]) => {
      const needsCheck = entry.otherScore !== undefined || entry.isMerged;
      if (!entry.problem && !needsCheck) return [];
      const kind = entry.problem ? 'unsaved' : 'check';
      return [{ target, kind, isOnScreen: key === onScreen }];
    });
    for (const listener of listeners) listener();
  }

  /** After every change to `review`: keeps its stored copy and the screen in step. */
  function update(review: StoredReview): void {
    const { target, draft, editedAt } = review;
    // A failure is over when there is nothing left to send.
    if (!hasSomethingToSend(draft)) review.problem = null;
    review.entry = toEntry(draft, review.problem, review.inFlight.length > 0);
    if (hasChanges(draft)) storage.writeDraft({ target, draft, editedAt });
    else storage.removeDraft(target);
    notify();
  }

  // ─── What the pages read ───────────────────────────────────────────────────

  function getLocal(target: ReviewTarget): ReviewEntry | null {
    return reviews.get(keyOf(target))?.entry ?? null;
  }

  /** A new array only when something changed. */
  function getAttention(): Attention[] {
    return attention;
  }

  /** Says which review the officer is looking at. Returns the end of that. */
  function showOnScreen(target: ReviewTarget): () => void {
    const key = keyOf(target);
    onScreen = key;
    notify();
    return () => {
      if (onScreen !== key) return;
      onScreen = null;
      notify();
    };
  }

  /**
   * When this tab saved a version that neither the page nor the store has. A
   * reload can overtake the save it causes, so the page comes without it.
   */
  function findMissedSave(
    target: ReviewTarget,
    server: MyReview | null,
  ): string | null {
    const savedAt = storage.readSavedAt(target);
    const shown = pickNewest(getLocal(target), server);
    return savedAt && savedAt > (shown.savedAt ?? '') ? savedAt : null;
  }

  /** The stored scores this page knows of. */
  function getStoredScores() {
    return [...reviews.values()].flatMap(({ target, draft: { base } }) =>
      base ? [{ target, score: base.score, savedAt: base.updatedAt }] : [],
    );
  }

  /**
   * Whether anything isn't confirmed by the server. While that is so, don't
   * refresh the page: a session that has ended would send the officer away.
   */
  function hasUnsaved(): boolean {
    return [...reviews.values()].some(
      ({ draft, inFlight }) => inFlight.length > 0 || hasChanges(draft),
    );
  }

  // ─── Changing a review ─────────────────────────────────────────────────────

  function addReview(stored: StoredDraft): StoredReview {
    const review: StoredReview = {
      ...stored,
      entry: toEntry(stored.draft),
      problem: null,
      inFlight: [],
      failures: 0,
    };
    reviews.set(keyOf(stored.target), review);
    return review;
  }

  /** Changes the review on screen and saves it: a score at once, notes after a pause. */
  function edit(
    target: ReviewTarget,
    server: MyReview | null,
    patch: Changes,
  ): void {
    const known = reviews.get(keyOf(target));
    const shown = pickNewest(known?.entry ?? null, server);
    const draft = applyEdit(
      known && shown === known.entry
        ? known.draft
        : { ...draftFrom(server), isMerged: shown.isMerged },
      patch,
    );
    const editedAt = Date.now();
    const review = known ?? addReview({ target, draft, editedAt });
    Object.assign(review, { draft, editedAt, problem: null });
    update(review);
    schedule(review, 'score' in patch ? 0 : NOTES_DELAY_MS);
  }

  /** The officer has seen that the notes hold two versions. */
  function acknowledgeMerge(target: ReviewTarget): void {
    const review = reviews.get(keyOf(target));
    if (!review) return;
    review.draft = { ...review.draft, isMerged: false };
    update(review);
  }

  // ─── Saving ────────────────────────────────────────────────────────────────

  function schedule(review: StoredReview, delay: number): void {
    clearTimeout(review.timer);
    review.timer = setTimeout(() => void save(review), delay);
  }

  function retryLater(review: StoredReview): void {
    review.failures += 1;
    schedule(review, Math.min(2000 * 2 ** review.failures, MAX_RETRY_MS));
  }

  /** `isLastChance` is for a page being closed: it doesn't wait for the save before it. */
  async function save(
    review: StoredReview,
    isLastChance = false,
  ): Promise<void> {
    clearTimeout(review.timer);
    if (!hasSomethingToSend(review.draft)) return;
    const changes = changesToSend(review.draft);
    const last = review.inFlight.at(-1);
    // The save in flight looks for something newer when it finishes.
    if (last && (!isLastChance || isSameChange(last, changes))) return;
    if ((changes.notes?.length ?? 0) > MAX_NOTES) {
      review.problem = 'These notes are too long to save. Shorten them.';
      update(review);
      return;
    }

    const basedOn = review.draft.base?.updatedAt ?? null;
    review.draft = recordSend(review.draft, changes);
    review.inFlight.push(changes);
    update(review);
    const result = await send(review.target, { ...changes, basedOn });
    review.inFlight = review.inFlight.filter((one) => one !== changes);
    // Forgotten while it was on its way, so it must not be stored again.
    if (reviews.get(keyOf(review.target)) !== review) return;

    if (result.type === 'failed') {
      review.problem = result.problem;
      update(review);
      // A later save may have worked already. Then this failure is no problem.
      if (!review.problem) return;
      if (result.canRetry) retryLater(review);
      // Refused for good, but what was typed since hasn't had its try.
      else if (!isSameChange(changesToSend(review.draft), changes)) {
        schedule(review, 0);
      }
      return;
    }

    const { type, stored } = result;
    const knownAt = review.draft.base?.updatedAt ?? '';
    if (type === 'saved') {
      review.draft = confirmSave(review.draft, changes, stored);
    } else if (stored.updatedAt > knownAt) {
      review.draft = rebase(review.draft, stored);
    }
    if (stored.updatedAt > knownAt) {
      storage.writeSavedAt(review.target, stored.updatedAt);
    }
    review.problem = null;
    update(review);

    // Newer text, or a conflict that is now settled, goes out at once. An answer
    // that doesn't help waits longer each time, so it can't go round and round.
    const isStuck =
      type === 'saved'
        ? isSameChange(changesToSend(review.draft), changes)
        : stored.updatedAt <= (basedOn ?? '');
    if (isStuck) return retryLater(review);
    review.failures = 0;
    schedule(review, 0);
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
    changes: Changes & { basedOn: string | null },
  ): Promise<SendResult> {
    pageId ??= crypto.randomUUID();
    editNumber += 1;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const response = await browser.fetch(
        `/review/${applicationId}/my-review`,
        {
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
          signal: abort.signal,
        },
      );
      const { status } = response;
      if (response.ok || status === 409) {
        const { review } = (await response.json()) as { review?: MyReview };
        return review
          ? { type: response.ok ? 'saved' : 'conflict', stored: review }
          : failed(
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
      return failed('Not saved because of a server error. Retrying.', true);
    } catch {
      return failed(
        'Not saved because there is no connection. Retrying.',
        true,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /** Saves this review now, if it needs it. */
  function flush(target: ReviewTarget): void {
    const review = reviews.get(keyOf(target));
    if (review) void save(review);
  }

  function flushAll(isLastChance = false): void {
    for (const review of reviews.values()) void save(review, isLastChance);
  }

  // ─── The page around it ────────────────────────────────────────────────────

  function reviewsOf(userId: string): StoredReview[] {
    return [...reviews.values()].filter(
      ({ target }) => target.userId === userId,
    );
  }

  /** Picks up what a reload, or a session that ended, left behind, and saves it. */
  function restoreDrafts(userId: string): void {
    for (const stored of storage.readDrafts(userId)) {
      if (!reviews.has(keyOf(stored.target))) schedule(addReview(stored), 0);
    }
    // Signed in again without a reload: try what failed before.
    for (const review of reviewsOf(userId)) {
      if (review.problem) schedule(review, 0);
    }
    notify();
  }

  /** Saves when the page is hidden, and warns before closing one with unsaved work. */
  function watchPage(): () => void {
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

  /**
   * Before signing out: saves everything of this officer's, also what an earlier
   * page left in this tab, so it works on any page. False when something still
   * isn't saved after a few seconds, or waits for the officer to choose.
   */
  async function saveDrafts(userId: string): Promise<boolean> {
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
  function forgetDrafts(userId: string): void {
    for (const review of reviewsOf(userId)) {
      clearTimeout(review.timer);
      reviews.delete(keyOf(review.target));
    }
    storage.forget(userId);
    notify();
  }

  return {
    subscribe,
    getLocal,
    getAttention,
    showOnScreen,
    findMissedSave,
    getStoredScores,
    hasUnsaved,
    edit,
    acknowledgeMerge,
    flush,
    flushAll,
    restoreDrafts,
    watchPage,
    saveDrafts,
    forgetDrafts,
  };
}

/** The one this page uses. */
export const {
  subscribe,
  getLocal,
  getAttention,
  showOnScreen,
  findMissedSave,
  getStoredScores,
  hasUnsaved,
  edit,
  acknowledgeMerge,
  flush,
  restoreDrafts,
  watchPage,
  saveDrafts,
  forgetDrafts,
} = createReviewStore({
  getStorage: () => sessionStorage,
  fetch: (...request) => fetch(...request),
});
