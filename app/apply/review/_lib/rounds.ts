/** Which round of an applicant counts for this officer right now, and how far they are. */
import { roundFor } from '@/lib/portal/stages';
import {
  REVIEW_ROUNDS,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

/** One round of one applicant, as this officer may see it. */
export type RoundView = {
  myScore: number | null;
  /** How many officers scored, this one included. */
  scores: number;
  /** Null when nobody scored, and when it is hidden. */
  average: number | null;
  /** Others scored and this officer hasn't, so the average stays on the server. */
  isHidden: boolean;
};

type Reviewed<Round> = { stage: Stage; rounds: Record<ReviewRound, Round> };

/** Whether this officer still has a score to give in the round of the stage. */
export function isUnscored({ stage, rounds }: Reviewed<RoundView>): boolean {
  const round = roundFor(stage);
  return round !== null && rounds[round].myScore === null;
}

/**
 * The round whose scores the list shows, and an applicant's page opens on: after
 * a decision, the last with any.
 */
export function shownRound({
  stage,
  rounds,
}: Reviewed<{ scores: number }>): ReviewRound {
  return (
    roundFor(stage) ??
    REVIEW_ROUNDS.findLast((round) => rounds[round].scores > 0) ??
    'application'
  );
}

/** How far this officer is. Applicants with a decision don't count. */
export function progressOf(items: Reviewed<RoundView>[]): {
  scored: number;
  total: number;
} {
  const total = items.filter(({ stage }) => roundFor(stage) !== null).length;
  return { scored: total - items.filter(isUnscored).length, total };
}
