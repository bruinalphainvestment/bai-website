/**
 * A copy of unsaved answers in this tab's session storage, one for each
 * application. Signing out removes every key that starts with `bai-`.
 */
import type { Answers } from '@/lib/portal/types';

export type Backup = {
  answers: Answers;
  /** What the server had when these edits began. */
  base: Answers;
  /** Sent, with no word back: the server may or may not have them. */
  unconfirmed: Answers[];
};

function keyFor(applicationId: string): string {
  return `bai-application-${applicationId}`;
}

export function writeBackup(applicationId: string, backup: Backup): void {
  try {
    sessionStorage.setItem(keyFor(applicationId), JSON.stringify(backup));
  } catch {
    // Storage is full or off. The page itself still has everything.
  }
}

export function dropBackup(applicationId: string): void {
  try {
    sessionStorage.removeItem(keyFor(applicationId));
  } catch {
    // As above.
  }
}

export function readBackup(applicationId: string): Backup | null {
  try {
    const backup = JSON.parse(
      sessionStorage.getItem(keyFor(applicationId)) ?? 'null',
    ) as Partial<Backup> | null;
    if (!backup?.answers || !backup.base) return null;
    return {
      answers: backup.answers,
      base: backup.base,
      unconfirmed: backup.unconfirmed ?? [],
    };
  } catch {
    return null;
  }
}
