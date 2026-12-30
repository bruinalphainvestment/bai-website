'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import { count, formatAverage } from '@/lib/portal/format';
import type { ReviewRound } from '@/lib/portal/types';

import { queryToHash } from '../../_lib/list';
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
      <div className="mt-5" aria-live="polite">
        <h3 className="font-semibold">Other officers</h3>
        <p>
          {count(othersCount, 'officer')} reviewed this round. Score it yourself
          first, then you see what they said.
        </p>
        {isAdmin ? (
          <Link
            href={`?${params}${queryToHash(query)}`}
            replace
            scroll={false}
            prefetch={false}
            className="rv-link"
          >
            Show me now
          </Link>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mt-5" aria-live="polite">
      <h3 className="font-semibold">Other officers</h3>
      {others.length === 0 ? (
        <p className="ap-muted">Nobody else has reviewed this round yet.</p>
      ) : (
        <>
          <Average others={others} myScore={myScore} />
          <ul className="mt-2 space-y-3">
            {others.map((review) => (
              <li key={review.id}>
                <p className="flex justify-between gap-4">
                  <span className="font-semibold wrap-anywhere">
                    {review.name}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {review.score === null
                      ? 'No score'
                      : `${review.score} of 5`}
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
        </>
      )}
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
    <p>
      Average {formatAverage(average)} from {count(scores.length, 'score')}
      {myScore === null ? null : ', yours included'}.
    </p>
  );
}
