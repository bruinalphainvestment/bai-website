/**
 * Drafts in sessionStorage. They survive a reload and signing in again, and are
 * gone when the tab closes, or after a day, because the computer may be shared.
 */
import type { ReviewRound } from '@/lib/portal/types';

import type { Draft } from './draft';

export type ReviewTarget = {
  /** Keeps two officers who share a browser tab apart. */
  userId: string;
  applicationId: string;
  round: ReviewRound;
};

export type StoredDraft = {
  target: ReviewTarget;
  draft: Draft;
  /** When the officer last changed it, in milliseconds. */
  editedAt: number;
};

const PREFIX = 'bai-review:';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function keyOf({ userId, applicationId, round }: ReviewTarget): string {
  return `${userId}/${applicationId}/${round}`;
}

export function writeDraft(stored: StoredDraft): void {
  try {
    sessionStorage.setItem(
      PREFIX + keyOf(stored.target),
      JSON.stringify(stored),
    );
  } catch {
    // Storage can be off or full. Saving to the server still works.
  }
}

export function removeDraft(target: ReviewTarget): void {
  try {
    sessionStorage.removeItem(PREFIX + keyOf(target));
  } catch {
    // Nothing was stored either.
  }
}

const LAST_SAVED_KEY = 'bai-review-saved-at';

export function writeLastSavedAt(savedAt: string): void {
  try {
    sessionStorage.setItem(LAST_SAVED_KEY, savedAt);
  } catch {
    // Without it, only a reload that overtakes its own save shows older text.
  }
}

export function readLastSavedAt(): string | null {
  try {
    return sessionStorage.getItem(LAST_SAVED_KEY);
  } catch {
    return null;
  }
}

function parseDraft(text: string | null): StoredDraft | null {
  try {
    const stored = JSON.parse(text ?? '') as Partial<StoredDraft>;
    const isUsable =
      typeof stored.target?.applicationId === 'string' &&
      typeof stored.draft?.content?.notes === 'string' &&
      Array.isArray(stored.draft.sent) &&
      typeof stored.editedAt === 'number' &&
      Date.now() - stored.editedAt < MAX_AGE_MS;
    return isUsable ? (stored as StoredDraft) : null;
  } catch {
    return null;
  }
}

/** This officer's drafts. Expired ones are removed, whoever they belong to. */
export function readDrafts(userId: string): StoredDraft[] {
  try {
    const keys = Object.keys(sessionStorage).filter((key) =>
      key.startsWith(PREFIX),
    );
    return keys.flatMap((key) => {
      const stored = parseDraft(sessionStorage.getItem(key));
      if (!stored) sessionStorage.removeItem(key);
      return stored?.target.userId === userId ? [stored] : [];
    });
  } catch {
    return [];
  }
}
