/**
 * Which applicants this officer still has to score, and who comes next. The
 * browser gets ids only: no score, and nothing about what other officers did.
 */
import { recordOf } from '@/lib/portal/record';
import { REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import type { ListItem } from '../../_lib/list';
import { isUnscored, roundFor } from '../../_lib/queue';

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

/**
 * The ids left to score. `isScoredHere` knows the scores this tab gave since
 * the page was made, which may still be on their way to the server.
 */
export function findUnscored(
  roundIds: RoundIds,
  isScoredHere: (id: string, round: ReviewRound) => boolean,
): string[] {
  return REVIEW_ROUNDS.flatMap((round) =>
    roundIds[round].unscored.filter((id) => !isScoredHere(id, round)),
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
