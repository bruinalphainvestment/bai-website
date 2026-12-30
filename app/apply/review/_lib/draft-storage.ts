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

const DRAFT_PREFIX = 'bai-review:';
/** `updatedAt` of the newest save this tab knows of. No text. */
const SAVED_PREFIX = 'bai-review-saved:';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function keyOf({ userId, applicationId, round }: ReviewTarget): string {
  return `${userId}/${applicationId}/${round}`;
}

function parseDraft(text: string | null): StoredDraft | null {
  const stored = JSON.parse(text ?? 'null') as Partial<StoredDraft> | null;
  const isUsable =
    typeof stored?.target?.applicationId === 'string' &&
    typeof stored.draft?.content?.notes === 'string' &&
    Array.isArray(stored.draft.sent) &&
    typeof stored.editedAt === 'number' &&
    Date.now() - stored.editedAt < MAX_AGE_MS;
  return isUsable ? (stored as StoredDraft) : null;
}

/** `getStorage` may throw, and storage can be full. Saving works without it. */
export function createDraftStorage(getStorage: () => Storage) {
  function attempt<T>(action: (storage: Storage) => T, otherwise: T): T {
    try {
      return action(getStorage());
    } catch {
      return otherwise;
    }
  }
  const read = (key: string) =>
    attempt((storage) => storage.getItem(key), null);
  const write = (key: string, value: string) =>
    attempt((storage) => storage.setItem(key, value), undefined);
  const remove = (key: string) =>
    attempt((storage) => storage.removeItem(key), undefined);
  const keysFrom = (prefix: string) =>
    attempt((storage) => Object.keys(storage), []).filter((key) =>
      key.startsWith(prefix),
    );

  return {
    writeDraft(stored: StoredDraft): void {
      write(DRAFT_PREFIX + keyOf(stored.target), JSON.stringify(stored));
    },

    removeDraft(target: ReviewTarget): void {
      remove(DRAFT_PREFIX + keyOf(target));
    },

    /** This officer's drafts. Expired ones are removed, whoever they belong to. */
    readDrafts(userId: string): StoredDraft[] {
      return keysFrom(DRAFT_PREFIX).flatMap((key) => {
        const stored = attempt(() => parseDraft(read(key)), null);
        if (!stored) remove(key);
        return stored?.target.userId === userId ? [stored] : [];
      });
    },

    writeSavedAt(target: ReviewTarget, savedAt: string): void {
      write(SAVED_PREFIX + keyOf(target), savedAt);
    },

    readSavedAt(target: ReviewTarget): string | null {
      return read(SAVED_PREFIX + keyOf(target));
    },

    /** Everything of this officer's. */
    forget(userId: string): void {
      for (const prefix of [DRAFT_PREFIX, SAVED_PREFIX]) {
        keysFrom(`${prefix}${userId}/`).forEach(remove);
      }
    },
  };
}
