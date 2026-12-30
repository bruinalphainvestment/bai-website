'use client';

import { useEffect, useRef } from 'react';

import { ROUND_LABELS } from '@/lib/portal/stages';
import { MAX_NOTES, type ReviewRound } from '@/lib/portal/types';

import { useShortcuts } from '../../_components/use-shortcuts';
import type { RoundReviews } from '../../_lib/load';
import {
  acknowledgeMerge,
  flush,
  type ReviewEntry,
  type ReviewTarget,
} from '../../_lib/review-store';
import { isLeaving } from '../../_lib/shortcuts';
import { NextUnscored } from './next-unscored';
import { NotesField } from './notes-field';
import { OtherReviews } from './other-reviews';
import { RoundSwitch } from './round-switch';
import { useFreshReviews } from './use-fresh-reviews';
import type { Queue } from './use-queue';
import { useReview } from './use-review';

const SCORES = [1, 2, 3, 4, 5];

type Props = {
  target: ReviewTarget;
  reviews: RoundReviews;
  queue: Queue;
  /** Whether a number key gives a score from anywhere on the page. */
  hasScoreKeys: boolean;
  isAdmin: boolean;
  onRoundChange: (round: ReviewRound) => void;
};

/** One round: this officer's score and notes, then everyone else's. */
export function ReviewPanel({
  target,
  reviews,
  queue,
  hasScoreKeys,
  isAdmin,
  onRoundChange,
}: Props) {
  const { mine } = reviews;
  const { userId, applicationId, round } = target;
  const { entry, change } = useReview(target, mine);
  useFreshReviews(entry.score, mine?.score ?? null);

  useEffect(
    () => () => flush({ userId, applicationId, round }),
    [userId, applicationId, round],
  );

  const nextRef = useRef<HTMLAnchorElement>(null);
  const scoresRef = useRef<HTMLFieldSetElement>(null);
  const scoreByKey = (score: number) => {
    const canScore =
      hasScoreKeys || scoresRef.current?.contains(document.activeElement);
    if (!canScore) return false;
    if (!isLeaving()) change({ score });
  };
  useShortcuts({
    n: () => nextRef.current?.click(),
    ...Object.fromEntries(
      SCORES.map((score) => [score, () => scoreByKey(score)]),
    ),
  });

  return (
    <section aria-labelledby="your-review" className="rv-review">
      <div className="rv-review-part">
        <h2 id="your-review" className="ap-display rv-heading">
          Your review
        </h2>
        <RoundSwitch target={target} onChange={onRoundChange} />
      </div>

      {/* Under the thumb on a phone, whatever else is on the screen. */}
      <div className="rv-score-bar">
        <fieldset ref={scoresRef}>
          {/* A child of the fieldset itself, or the group has no name. */}
          <legend className="rv-small mb-1 font-semibold">
            {ROUND_LABELS[round]} score{' '}
            <span className="ap-muted font-normal">1 low, 5 high</span>
          </legend>
          <div className="rv-scores">
            {SCORES.map((score) => (
              <label key={score}>
                <input
                  type="radio"
                  name="score"
                  value={score}
                  checked={entry.score === score}
                  onChange={({ currentTarget }) => {
                    // Safari doesn't focus what is clicked, and the number keys
                    // go by the focus.
                    currentTarget.focus();
                    change({ score });
                  }}
                />
                {score}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="rv-score-bar-next">
          <NextUnscored queue={queue} isShort />
        </div>
      </div>

      <div className="rv-review-part">
        {entry.otherScore !== undefined ? (
          <ScoreChoice
            here={entry.score}
            other={entry.otherScore}
            onChoose={(score) => change({ score })}
          />
        ) : null}
        <NotesField
          notes={entry.notes}
          isMerged={entry.isMerged}
          onChange={(notes) => change({ notes })}
          onBlur={() => flush(target)}
          onDismiss={() => acknowledgeMerge(target)}
        />
        <div className="flex items-start justify-between gap-4">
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
            {Math.abs(MAX_NOTES - entry.notes.length).toLocaleString('en-US')}{' '}
            characters {entry.notes.length > MAX_NOTES ? 'too many' : 'left'}
          </p>
        ) : null}
        <div className="rv-next">
          <NextUnscored ref={nextRef} queue={queue} />
          {queue.left > 0 ? (
            <p className="rv-small ap-muted tabular-nums">
              {queue.left} left to score
            </p>
          ) : null}
        </div>

        <OtherReviews
          reviews={reviews}
          myScore={mine?.score ?? null}
          round={round}
          isAdmin={isAdmin}
        />
      </div>
    </section>
  );
}

/** Two pages, two scores. Only the officer knows which one they mean. */
function ScoreChoice({
  here,
  other,
  onChoose,
}: {
  here: number | null;
  other: number | null;
  onChoose: (score: number | null) => void;
}) {
  return (
    <div role="alert" className="rv-notice rv-small mt-3">
      <p>
        Score here: {here ?? 'none'}. Score in another tab or device:{' '}
        {other ?? 'none'}. Select one to keep.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {[here, other].map((score) => (
          <button
            key={score}
            type="button"
            className="rv-button"
            onClick={() => onChoose(score)}
          >
            Keep {score ?? 'no score'}
          </button>
        ))}
      </div>
    </div>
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
      <div role="alert" className="rv-small pt-1.5">
        <p>
          <strong className="rv-status" data-tone="bad">
            Not saved.
          </strong>{' '}
          {entry.problem}
        </p>
        <button
          type="button"
          className="rv-link"
          disabled={entry.isSending}
          onClick={onRetry}
        >
          {entry.isSending ? 'Saving' : 'Save review'}
        </button>
      </div>
    );
  }
  const text = {
    unsaved: 'Not saved yet',
    saving: 'Saving',
    choose: 'Not saved. Select a score to keep.',
    saved: entry.savedAt ? 'Saved' : 'Saves automatically',
  }[entry.status];
  return (
    <p role="status" className="rv-small rv-status ap-muted py-1.5">
      {text}
    </p>
  );
}
