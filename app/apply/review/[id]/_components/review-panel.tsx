'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

import { REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import { formatAverage, formatTime } from '../../_lib/format';
import { isShortcut } from '../../_lib/shortcuts';
import { ROUND_LABELS } from '../../_lib/list';
import type { OtherReview, RoundReviews } from '../../_lib/load';
import {
  flush,
  resume,
  type ReviewEntry,
  type ReviewTarget,
} from '../../_lib/review-store';
import { useReview } from './use-review';

const SCORES = [1, 2, 3, 4, 5];
const MAX_NOTES = 10_000;

type Props = {
  target: ReviewTarget;
  reviews: RoundReviews;
  isAdmin: boolean;
  onRoundChange: (round: ReviewRound) => void;
};

/** One round: this officer's score and notes, then everyone else's. */
export function ReviewPanel({
  target,
  reviews,
  isAdmin,
  onRoundChange,
}: Props) {
  const { mine } = reviews;
  const { userId, applicationId, round } = target;
  const { entry, change } = useReview(target, mine);
  const router = useRouter();

  useEffect(() => {
    const current = { userId, applicationId, round };
    resume(current, mine);
    return () => flush(current);
    // Only when the page or the round changes: `mine` is what it started from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, applicationId, round]);

  // Saving a score is what lets this officer see the others, which only the
  // server can send.
  const isBehind =
    entry.status === 'saved' && entry.score !== (mine?.score ?? null);
  useEffect(() => {
    if (isBehind) router.refresh();
  }, [isBehind, router]);

  // Notes typed on a phone show up on the laptop when the officer returns to it.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [router]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const score = Number(event.key);
      if (!SCORES.includes(score) || !isShortcut(event)) return;
      event.preventDefault();
      change({ score });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [change]);

  return (
    <section aria-labelledby="my-review" className="rv-section">
      <h2 id="my-review" className="ap-display rv-heading">
        My review
      </h2>
      <div role="group" aria-label="Round" className="rv-rounds mt-1 mb-4">
        {REVIEW_ROUNDS.map((one) => (
          <button
            key={one}
            type="button"
            aria-pressed={one === round}
            onClick={() => onRoundChange(one)}
          >
            {ROUND_LABELS[one]}
          </button>
        ))}
      </div>

      <fieldset>
        <div className="mb-1 flex items-center justify-between gap-4">
          <legend className="float-left text-sm font-semibold">
            Score{' '}
            <span className="ap-muted font-normal">1 is low, 5 is high</span>
          </legend>
        </div>
        <div className="rv-scores clear-both">
          {SCORES.map((score) => (
            <label key={score}>
              <input
                type="radio"
                name="score"
                value={score}
                checked={entry.score === score}
                onChange={() => change({ score })}
              />
              {score}
            </label>
          ))}
        </div>
      </fieldset>

      <label htmlFor="review-notes" className="rv-label mt-4">
        Notes
      </label>
      <textarea
        id="review-notes"
        className="rv-input"
        maxLength={MAX_NOTES}
        value={entry.notes}
        onChange={(event) => change({ notes: event.target.value })}
        onBlur={() => flush(target)}
      />
      <div className="mt-1 flex items-start justify-between gap-4">
        <SaveStatus entry={entry} onRetry={() => flush(target)} />
        {entry.score !== null ? (
          <button
            type="button"
            className="rv-link rv-small shrink-0"
            onClick={() => change({ score: null })}
          >
            Clear score
          </button>
        ) : null}
      </div>
      {entry.notes.length > MAX_NOTES - 500 ? (
        <p className="rv-small ap-muted">
          {(MAX_NOTES - entry.notes.length).toLocaleString('en-US')} characters
          left.
        </p>
      ) : null}

      <Others
        reviews={reviews}
        myScore={mine?.score ?? null}
        round={round}
        isAdmin={isAdmin}
      />
    </section>
  );
}

function SaveStatus({
  entry,
  onRetry,
}: {
  entry: ReviewEntry;
  onRetry: () => void;
}) {
  if (entry.status === 'failed') {
    return (
      <div role="alert" className="rv-small">
        <p className="rv-status" data-tone="bad">
          Not saved.
        </p>
        <p>{entry.problem} Your notes are still here.</p>
        <button type="button" className="rv-link" onClick={onRetry}>
          Save now
        </button>
      </div>
    );
  }
  const text = {
    unsaved: 'Not saved yet',
    saving: 'Saving',
    saved: entry.savedAt
      ? `Saved at ${formatTime(entry.savedAt)}`
      : 'Saves as you type',
  }[entry.status];
  return (
    <p role="status" className="rv-small rv-status ap-muted py-1.5">
      {text}
    </p>
  );
}

function Others({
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
  const officers = othersCount === 1 ? '1 officer' : `${othersCount} officers`;

  if (others === null) {
    const params = new URLSearchParams(searchParams);
    params.set('round', round);
    params.set('reveal', round);
    return (
      <div className="mt-5" aria-live="polite">
        <h3 className="font-semibold">Other officers</h3>
        <p>
          {officers} reviewed this round. Score it yourself first, then you see
          what they said.
        </p>
        {isAdmin ? (
          <Link
            href={`?${params}`}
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
      Average {formatAverage(average)} from{' '}
      {scores.length === 1 ? '1 score' : `${scores.length} scores`}
      {myScore === null ? null : ', yours included'}.
    </p>
  );
}
