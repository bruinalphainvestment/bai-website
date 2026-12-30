import type { ReviewRound } from '@/lib/portal/types';

/**
 * Lets the notice above an applicant's page switch the page to another round.
 * A link would ask the server first, which is no help when the connection is
 * what went wrong.
 */
let show: ((round: ReviewRound) => void) | null = null;

export function showRound(round: ReviewRound): void {
  show?.(round);
}

/** For the page that has the rounds. Returns the end of that. */
export function onShowRound(
  listener: (round: ReviewRound) => void,
): () => void {
  show = listener;
  return () => {
    if (show === listener) show = null;
  };
}
