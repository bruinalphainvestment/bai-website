import {
  REVIEW_ROUNDS,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

import type { ListItem } from './list';

/** The round an applicant is being reviewed for. Null once there is a decision. */
export function roundFor(stage: Stage): ReviewRound | null {
  switch (stage) {
    case 'applied':
      return 'application';
    case 'coffeeChat':
      return 'coffeeChat';
    case 'finalRound':
      return 'finalRound';
    default:
      return null;
  }
}

/** Whether this officer still has a score to give in that round. */
export function isUnscored(item: Pick<ListItem, 'stage' | 'rounds'>): boolean {
  const round = roundFor(item.stage);
  return round !== null && item.rounds[round].myScore === null;
}

/**
 * The round whose scores the list shows, and an applicant's page opens on: after
 * a decision, the last with any.
 */
export function shownRound(item: {
  stage: Stage;
  rounds: Record<ReviewRound, { scores: number }>;
}): ReviewRound {
  return (
    roundFor(item.stage) ??
    REVIEW_ROUNDS.findLast((round) => item.rounds[round].scores > 0) ??
    'application'
  );
}

/** How far this officer is. Applicants with a decision don't count. */
export function progressOf(items: Pick<ListItem, 'stage' | 'rounds'>[]): {
  scored: number;
  total: number;
} {
  const total = items.filter(({ stage }) => roundFor(stage) !== null).length;
  return { scored: total - items.filter(isUnscored).length, total };
}
