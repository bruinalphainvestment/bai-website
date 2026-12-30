/**
 * A copy of unsaved answers in this tab's session storage, one for each
 * application. Signing out removes every key that starts with `bai-`.
 */
import type { Answers } from '@/lib/portal/types';

import type { WriteRequest } from './protocol';

/** Answers the server has or had. Every save and submit makes a version one higher. */
export type Snapshot = { version: number; answers: Answers };

/** A save or a submit that had no answer, so it may or may not have arrived. */
export type Sent = Snapshot & {
  id: number;
  isSubmit: boolean;
  /** The id of the one it follows, when it was sent without waiting for that. */
  after: number | null;
};

export type Backup = {
  account: string;
  application: string;
  formId: string;
  answers: Answers;
  /** What the server had when these edits began. */
  base: Snapshot;
  pending: Sent[];
};

const PREFIX = 'bai-application-';

export function writeBackup(backup: Backup): void {
  try {
    sessionStorage.setItem(PREFIX + backup.application, JSON.stringify(backup));
  } catch {
    // Storage is full or off. The page itself still has everything.
  }
}

export function dropBackup(application: string): void {
  try {
    sessionStorage.removeItem(PREFIX + application);
  } catch {
    // As above.
  }
}

export function readBackup(application: string): Backup | null {
  try {
    const backup = JSON.parse(
      sessionStorage.getItem(PREFIX + application) ?? 'null',
    ) as Partial<Backup> | null;
    const isWhole =
      backup?.answers &&
      backup.pending &&
      typeof backup.base?.version === 'number' &&
      backup.application === application;
    return isWhole ? (backup as Backup) : null;
  } catch {
    return null;
  }
}

/** This person's backups, for every application they have one for. */
export function readBackups(account: string): Backup[] {
  try {
    return Object.keys(sessionStorage)
      .filter((key) => key.startsWith(PREFIX))
      .map((key) => readBackup(key.slice(PREFIX.length)))
      .filter((backup) => backup !== null)
      .filter((backup) => backup.account === account);
  } catch {
    return [];
  }
}

/**
 * The request that saves these answers without waiting for what was sent
 * before. While a submit is on its way they must not get ahead of it, even when
 * other saves came in between.
 */
export function saveRequest(
  { account, application, formId, answers, base, pending }: Backup,
  isSubmitting = false,
): WriteRequest {
  const last = pending.at(-1);
  return {
    account,
    application,
    formId,
    version: base.version,
    answers,
    ...(last && {
      after: { answers: last.answers, isRequired: isSubmitting },
    }),
  };
}
