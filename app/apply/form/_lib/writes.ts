/**
 * Saves and submits, as the page that sends them remembers them. A write that
 * got no answer may still arrive, or have arrived, and these say how to tell.
 * Pure: `draft-store.ts` decides when to send what.
 */
import { sameAnswers } from '@/lib/portal/form/answers';
import { asSubmitted } from '@/lib/portal/form/progress';
import type { Answers, FormSection } from '@/lib/portal/types';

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

/** All it takes to go on saving, also from another page. */
export type UnsavedWork = {
  account: string;
  application: string;
  formId: string;
  answers: Answers;
  /** What the server had when these edits began. */
  base: Snapshot;
  pending: Sent[];
};

/**
 * The newest version this write can still become. It arrives as the version
 * right after its own, or the one after that when it follows another. Then it
 * is too late.
 */
export function lastChance({ version, after }: Sent): number {
  return version + (after === null ? 1 : 2);
}

/**
 * The write that this version came from, if it was one of these. One of ours
 * that got no answer comes back looking like someone else's edit.
 */
export function findOwn(
  pending: Sent[],
  news: Snapshot,
  sections: FormSection[],
): Sent | undefined {
  return pending.find(
    (sent) =>
      news.version > sent.version &&
      news.version <= lastChance(sent) &&
      sameAnswers(
        // A submit was also trimmed on the way.
        sent.isSubmit ? asSubmitted(sections, sent.answers) : sent.answers,
        news.answers,
      ),
  );
}

/**
 * The request that saves these answers without waiting for what was sent
 * before. While a submit is on its way they must not get ahead of it, even when
 * other saves came in between.
 */
export function saveRequest(
  { account, application, formId, answers, base, pending }: UnsavedWork,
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
