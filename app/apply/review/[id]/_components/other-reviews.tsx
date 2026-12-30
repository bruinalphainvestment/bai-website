'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import { count, formatAverage } from '@/lib/portal/format';
import type { ReviewRound } from '@/lib/portal/types';

import { queryToHash } from '../../_lib/address';
import type { OtherReview, RoundReviews } from '../../_lib/load';
import { useSearchText } from '../../_lib/search-text';

/** What everyone else said about this round, once this officer has scored it. */
export function OtherReviews({
  reviews: { others, othersCount },
  myScore,
  round,
  isAdmin,
}: {
  reviews: RoundReviews;
  myScore: number | null;
  round: ReviewRound;
  isAdmin: boolean;
}) {
  const searchParams = useSearchParams();
  const query = useSearchText();

  if (others === null) {
    const params = new URLSearchParams(searchParams);
    params.set('round', round);
    params.set('reveal', round);
    return (
      <div className="rv-section rv-small" aria-live="polite">
        <p className="ap-muted">
          {count(othersCount, 'other review')}. Visible after you score.
        </p>
        {isAdmin ? (
          <Link
            href={`?${params}${queryToHash(query)}`}
            replace
            scroll={false}
            prefetch={false}
            className="rv-link"
          >
            Show other reviews
          </Link>
        ) : null}
      </div>
    );
  }
  if (others.length === 0) {
    return (
      <div className="rv-section rv-small" aria-live="polite">
        <p className="ap-muted">No other reviews.</p>
      </div>
    );
  }
  return (
    <div className="rv-section" aria-live="polite">
      <h3 className="font-semibold">Other reviews</h3>
      <Average others={others} myScore={myScore} />
      <ul className="mt-2.5 space-y-3">
        {others.map((review) => (
          <li key={review.id}>
            <p className="flex justify-between gap-4">
              <span className="font-semibold wrap-anywhere">{review.name}</span>
              <span className="shrink-0 tabular-nums">
                {review.score === null ? 'No score' : `${review.score} of 5`}
              </span>
            </p>
            {review.notes ? (
              <p className="wrap-anywhere whitespace-pre-line">
                {review.notes}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Average({
  others,
  myScore,
}: {
  others: OtherReview[];
  myScore: number | null;
}) {
  const scores = [myScore, ...others.map(({ score }) => score)].filter(
    (score) => score !== null,
  );
  if (scores.length === 0) return null;
  const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  return (
    <p className="rv-small ap-muted">
      Average {formatAverage(average)} from {count(scores.length, 'score')}
      {myScore === null ? null : ', yours included'}
    </p>
  );
}
