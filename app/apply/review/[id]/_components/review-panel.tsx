'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { MAX_NOTES, REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import { useAttention, useUnsaved } from '../../_components/use-unsaved';
import { ROUND_LABELS } from '../../_lib/list';
import type { RoundReviews } from '../../_lib/load';
import {
  acknowledgeMerge,
  flush,
  hasUnsaved,
  type ReviewEntry,
  type ReviewTarget,
} from '../../_lib/review-store';
import { isLeaving, isShortcut } from '../../_lib/shortcuts';
import { NextUnscored, type Queue } from './next-unscored';
import { OtherReviews } from './other-reviews';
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
  const router = useRouter();

  useEffect(
    () => () => flush({ userId, applicationId, round }),
    [userId, applicationId, round],
  );

  // Saving a score is what lets this officer see the others, which only the
  // server can send.
  const isUnsaved = useUnsaved();
  const attention = useAttention(userId);
  const isBehind = !isUnsaved && entry.score !== (mine?.score ?? null);
  useEffect(() => {
    if (isBehind) router.refresh();
  }, [isBehind, router]);

  // Notes typed on a phone show up on the laptop when the officer returns to it.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !hasUnsaved()) {
        router.refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [router]);

  const nextRef = useRef<HTMLAnchorElement>(null);
  const scoresRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const score = Number(event.key);
      const isNext = event.key === 'n';
      if ((!isNext && !SCORES.includes(score)) || !isShortcut(event)) return;
      const canScore =
        hasScoreKeys || scoresRef.current?.contains(document.activeElement);
      if (!isNext && !canScore) return;
      event.preventDefault();
      if (isNext) nextRef.current?.click();
      else if (!isLeaving()) change({ score });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [change, hasScoreKeys]);

  // A second version is added under the officer's own while they may be typing.
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<[number, number]>([0, 0]);
  const keepCaret = ({ currentTarget }: React.SyntheticEvent) => {
    const { selectionStart, selectionEnd } =
      currentTarget as HTMLTextAreaElement;
    caretRef.current = [selectionStart, selectionEnd];
  };
  useLayoutEffect(() => {
    if (entry.isMerged && document.activeElement === notesRef.current) {
      notesRef.current?.setSelectionRange(...caretRef.current);
    }
  }, [entry.isMerged]);

  return (
    <section aria-labelledby="your-review" className="rv-review">
      <div className="rv-review-part">
        <h2 id="your-review" className="ap-display rv-heading">
          Your review
        </h2>
        <div role="group" aria-label="Round" className="rv-rounds mt-1">
          {REVIEW_ROUNDS.map((one) => {
            const kind = attention.find(
              (other) =>
                other.target.applicationId === applicationId &&
                other.target.round === one,
            )?.kind;
            return (
              <button
                key={one}
                type="button"
                aria-pressed={one === round}
                data-attention={kind}
                onClick={() => onRoundChange(one)}
              >
                {ROUND_LABELS[one]}
                {kind ? (
                  <span className="sr-only">
                    {kind === 'unsaved' ? ', not saved' : ', needs attention'}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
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
                  onChange={() => change({ score })}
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
        <label htmlFor="review-notes" className="rv-label mt-4">
          Notes
        </label>
        <textarea
          ref={notesRef}
          id="review-notes"
          className="rv-input"
          maxLength={MAX_NOTES}
          value={entry.notes}
          onChange={(event) => {
            keepCaret(event);
            change({ notes: event.target.value });
          }}
          onSelect={keepCaret}
          onBlur={() => flush(target)}
        />
        {entry.isMerged ? (
          <div role="alert" className="rv-notice rv-small mt-2">
            <p>
              These notes were also changed in another tab or device. Combine
              the two versions above.
            </p>
            <button
              type="button"
              className="rv-link"
              onClick={() => {
                acknowledgeMerge(target);
                // The button goes away, and would take the focus along.
                notesRef.current?.focus();
              }}
            >
              Dismiss
            </button>
          </div>
        ) : null}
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
