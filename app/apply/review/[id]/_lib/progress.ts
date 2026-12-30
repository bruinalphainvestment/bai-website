/**
 * Which applicants this officer still has to score, and who comes next. The
 * browser gets ids only: no score, and nothing about what other officers did.
 */
import { recordOf } from '@/lib/portal/record';
import { REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import type { ListItem } from '../../_lib/list';
import { isUnscored, roundFor } from '../../_lib/queue';
import type { ReviewEntry } from '../../_lib/review-store';

/** By the round each applicant is in. Applicants with a decision are in none. */
export type RoundIds = Record<
  ReviewRound,
  { scored: string[]; unscored: string[] }
>;

export function idsByRound(
  items: Pick<ListItem, 'id' | 'stage' | 'rounds'>[],
): RoundIds {
  return recordOf(REVIEW_ROUNDS, (round) => {
    const inRound = items.filter((item) => roundFor(item.stage) === round);
    const idsWhere = (wanted: boolean) =>
      inRound.filter((item) => isUnscored(item) === wanted).map(({ id }) => id);
    return { scored: idsWhere(false), unscored: idsWhere(true) };
  });
}

/** A save this close to the moment the ids were read may be just too late for them. */
const MARGIN_MS = 10_000;

/**
 * Whether this tab has a score that counts although the ids lack it. One that
 * isn't stored yet always does. A stored one does until newer ids are here:
 * those know it, or know that it was cleared on another device.
 */
export function isScoredHere(
  local: Pick<ReviewEntry, 'score' | 'status' | 'savedAt'> | null,
  /** When the server started to read the ids. */
  idsReadAt: string,
): boolean {
  if (!local || local.score === null) return false;
  return (
    local.status !== 'saved' ||
    Date.parse(local.savedAt ?? '') > Date.parse(idsReadAt) - MARGIN_MS
  );
}

/** The ids left to score, without those that have a score in this tab. */
export function findUnscored(
  roundIds: RoundIds,
  hasScoreHere: (id: string, round: ReviewRound) => boolean,
): string[] {
  return REVIEW_ROUNDS.flatMap((round) =>
    roundIds[round].unscored.filter((id) => !hasScoreHere(id, round)),
  );
}

/** The first one after `id` in the list, going on from its start. Never `id` itself. */
export function nextAfter(
  order: string[],
  unscored: string[],
  id: string,
): string | null {
  const start = order.indexOf(id) + 1;
  const following = [...order.slice(start), ...order.slice(0, start)];
  return (
    following.find((other) => other !== id && unscored.includes(other)) ?? null
  );
}

/** Counts the applicants in the list who have a round to score. */
export function countScored(
  order: string[],
  roundIds: RoundIds,
  unscored: string[],
): { scored: number; total: number } {
  const toScore = new Set(
    REVIEW_ROUNDS.flatMap((round) => [
      ...roundIds[round].scored,
      ...roundIds[round].unscored,
    ]),
  );
  const listed = order.filter((id) => toScore.has(id));
  return {
    scored: listed.filter((id) => !unscored.includes(id)).length,
    total: listed.length,
  };
}
