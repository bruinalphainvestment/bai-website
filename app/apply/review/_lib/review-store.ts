/**
 * This officer's unsaved and just-saved reviews, for as long as the tab is
 * open. It lives outside React so that a save outlives the page that started
 * it, and so that going back shows what was typed, not an older server copy.
 *
 * Text that hasn't reached the server is also kept in sessionStorage, which
 * survives a reload and is gone when the tab closes.
 */
import type { ReviewRound } from '@/lib/portal/types';

import type { MyReview } from './load';

export type ReviewTarget = {
  /** Keeps two officers who share a browser tab apart. */
  userId: string;
  applicationId: string;
  round: ReviewRound;
};

type Content = { score: number | null; notes: string };

export type ReviewEntry = Content & {
  status: 'saved' | 'unsaved' | 'saving' | 'failed';
  /** Why it failed, for the officer. */
  problem: string | null;
  /** The server's clock at the last save; null when there is none. */
  savedAt: string | null;
};

type StoredReview = {
  target: ReviewTarget;
  entry: ReviewEntry;
  timer?: ReturnType<typeof setTimeout>;
  inFlight: boolean;
  /** Failures in a row. */
  failures: number;
};

const NOTES_DELAY_MS = 700;
const MAX_RETRY_MS = 30_000;
const STORAGE_PREFIX = 'bai-review:';

const reviews = new Map<string, StoredReview>();
const listeners = new Set<() => void>();
let lastSavedAt: string | null = null;
let failed: ReviewTarget[] = [];

function keyOf({ userId, applicationId, round }: ReviewTarget): string {
  return `${userId}/${applicationId}/${round}`;
}

function changed(): void {
  failed = [...reviews.values()]
    .filter(({ entry }) => entry.status === 'failed')
    .map(({ target }) => target);
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What the server had, as an entry. */
function fromServer(review: MyReview | null): ReviewEntry {
  return {
    score: review?.score ?? null,
    notes: review?.notes ?? '',
    status: 'saved',
    problem: null,
    savedAt: review?.updatedAt ?? null,
  };
}

export function getLocal(target: ReviewTarget): ReviewEntry | null {
  return reviews.get(keyOf(target))?.entry ?? null;
}

/** The newest version: this tab's, unless another device has saved since. */
export function pickNewest(
  local: ReviewEntry | null,
  server: MyReview | null,
): ReviewEntry {
  const isOlder =
    local?.status === 'saved' &&
    server !== null &&
    server.updatedAt > (local.savedAt ?? '');
  return local && !isOlder ? local : fromServer(server);
}

/** Reviews that could not be saved. A new array only when something changed. */
export function getFailed(): ReviewTarget[] {
  return failed;
}

/** When this tab last saved something, by the server's clock. */
export function getLastSavedAt(): string | null {
  return lastSavedAt;
}

// ─── The copy that survives a reload ─────────────────────────────────────────

type Backup = Content & { basedOn: string | null };

function writeBackup({ target, entry }: StoredReview): void {
  try {
    const { score, notes, savedAt } = entry;
    const backup: Backup = { score, notes, basedOn: savedAt };
    sessionStorage.setItem(
      STORAGE_PREFIX + keyOf(target),
      JSON.stringify(backup),
    );
  } catch {
    // Storage can be off or full. Saving to the server still works.
  }
}

function clearBackup(target: ReviewTarget): void {
  try {
    sessionStorage.removeItem(STORAGE_PREFIX + keyOf(target));
  } catch {
    // Nothing was stored either.
  }
}

function readBackup(target: ReviewTarget): Backup | null {
  try {
    const text = sessionStorage.getItem(STORAGE_PREFIX + keyOf(target));
    return text ? (JSON.parse(text) as Backup) : null;
  } catch {
    return null;
  }
}

/** Picks up text that a reload or a lost connection left behind, and saves it. */
export function resume(target: ReviewTarget, server: MyReview | null): void {
  if (reviews.has(keyOf(target))) return;
  const backup = readBackup(target);
  if (!backup) return;

  const saved = fromServer(server);
  if (backup.score === saved.score && backup.notes.trim() === saved.notes) {
    clearBackup(target);
    return;
  }
  // Written on another device since: keep both texts rather than choose one.
  const isBehind =
    backup.basedOn !== saved.savedAt && !backup.notes.startsWith(saved.notes);
  edit(target, saved, {
    score: backup.score ?? saved.score,
    notes: isBehind
      ? [saved.notes, backup.notes].filter(Boolean).join('\n\n')
      : backup.notes,
  });
}

// ─── Saving ──────────────────────────────────────────────────────────────────

/** Changes the review on screen and saves it: a score at once, notes after a pause. */
export function edit(
  target: ReviewTarget,
  current: ReviewEntry,
  patch: Partial<Content>,
): void {
  const key = keyOf(target);
  const review: StoredReview = reviews.get(key) ?? {
    target,
    entry: current,
    inFlight: false,
    failures: 0,
  };
  review.entry = { ...current, ...patch, status: 'unsaved', problem: null };
  reviews.set(key, review);
  writeBackup(review);
  schedule(review, 'score' in patch ? 0 : NOTES_DELAY_MS);
  changed();
}

function schedule(review: StoredReview, delay: number): void {
  clearTimeout(review.timer);
  review.timer = setTimeout(() => void save(review), delay);
}

/** `isLastChance` is for a page being closed: it doesn't wait for the save before it. */
async function save(review: StoredReview, isLastChance = false): Promise<void> {
  clearTimeout(review.timer);
  if (review.entry.status === 'saved') return;
  // The save in flight looks for newer text when it finishes.
  if (review.inFlight && !isLastChance) return;

  const { score, notes } = review.entry;
  review.inFlight = true;
  review.entry = { ...review.entry, status: 'saving' };
  changed();

  const result = await send(review.target, { score, notes });
  review.inFlight = false;
  const isCurrent =
    review.entry.score === score && review.entry.notes === notes;

  if (result.ok) {
    review.failures = 0;
    lastSavedAt = result.savedAt;
    review.entry = {
      ...review.entry,
      status: isCurrent ? 'saved' : 'unsaved',
      problem: null,
      savedAt: result.savedAt,
    };
    if (isCurrent) {
      clearBackup(review.target);
    } else {
      writeBackup(review);
      schedule(review, 0);
    }
  } else {
    review.failures += 1;
    review.entry = {
      ...review.entry,
      status: 'failed',
      problem: result.problem,
    };
    if (result.canRetry) {
      schedule(review, Math.min(2000 * 2 ** review.failures, MAX_RETRY_MS));
    }
  }
  changed();
}

type SendResult =
  | { ok: true; savedAt: string }
  | { ok: false; problem: string; canRetry: boolean };

async function send(
  { userId, applicationId, round }: ReviewTarget,
  content: Content,
): Promise<SendResult> {
  try {
    const response = await fetch(`/review/${applicationId}/my-review`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: userId, round, ...content }),
      // Finishes even when the tab closes.
      keepalive: true,
    });
    if (response.ok) {
      const { savedAt } = (await response.json()) as { savedAt: string };
      return { ok: true, savedAt };
    }
    if (response.status === 401) {
      return {
        ok: false,
        problem: 'You are signed out. Sign in again in this tab to save it.',
        canRetry: false,
      };
    }
    if (response.status === 409) {
      return {
        ok: false,
        problem:
          'Someone else is signed in now. Sign back in to your own account in this tab to save it.',
        canRetry: false,
      };
    }
    if (response.status < 500) {
      return {
        ok: false,
        problem:
          'You may no longer have access, or this application is gone. Copy your notes before you leave.',
        canRetry: false,
      };
    }
    return {
      ok: false,
      problem: 'Something went wrong on our side. Trying again soon.',
      canRetry: true,
    };
  } catch {
    return {
      ok: false,
      problem: 'No connection. Trying again soon.',
      canRetry: true,
    };
  }
}

/** Saves this review now, if it needs it. */
export function flush(target: ReviewTarget): void {
  const review = reviews.get(keyOf(target));
  if (review) void save(review);
}

export function flushAll(isLastChance = false): void {
  for (const review of reviews.values()) {
    const { status } = review.entry;
    if (status === 'unsaved' || status === 'failed') {
      void save(review, isLastChance);
    }
  }
}

/** Saves when the page is hidden, and warns before closing one that can't be saved. */
export function watchPage(): () => void {
  const onHide = () => {
    if (document.visibilityState === 'hidden') flushAll(true);
  };
  const onPageHide = () => flushAll(true);
  const onOnline = () => flushAll();
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (failed.length > 0) event.preventDefault();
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
