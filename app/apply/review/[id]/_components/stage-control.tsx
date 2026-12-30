'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';

import { formatDayAndTime } from '@/lib/portal/format';
import { STAGES, type Stage } from '@/lib/portal/types';

import { setStageAction } from '../../actions';

/** Moves the applicant internally, and says what they can see right now. */
export function StageControl({
  applicationId,
  stage,
  releasedStage,
  releasedAt,
  labels,
  isAdmin,
  isCurrentCycle,
}: {
  applicationId: string;
  stage: Stage;
  releasedStage: Stage | null;
  releasedAt: string | null;
  labels: Record<Stage, string>;
  isAdmin: boolean;
  /** Only the current cycle can be released. */
  isCurrentCycle: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [chosen, setChosen] = useState(stage);
  const [hasFailed, setHasFailed] = useState(false);

  const change = (next: Stage) => {
    setChosen(next);
    setHasFailed(false);
    startTransition(async () => {
      try {
        setHasFailed(!(await setStageAction({ applicationId, stage: next })));
      } catch {
        setHasFailed(true);
      }
    });
  };

  return (
    <section aria-labelledby="stage-heading" className="rv-section">
      <h2 id="stage-heading" className="ap-display rv-heading mb-2">
        <label htmlFor="stage">Stage</label>
      </h2>
      <select
        id="stage"
        className="rv-input rv-select"
        value={isPending ? chosen : stage}
        disabled={isPending}
        aria-describedby="stage-visibility"
        onChange={(event) => change(event.target.value as Stage)}
      >
        {STAGES.map((one) => (
          <option key={one} value={one}>
            {labels[one]}
          </option>
        ))}
      </select>
      <div id="stage-visibility" aria-live="polite" className="mt-2">
        {hasFailed ? (
          <p className="ap-error-text font-semibold">
            The stage was not saved. Check your connection and choose it again.
          </p>
        ) : null}
        {isPending ? (
          <p className="ap-muted">Saving</p>
        ) : stage === releasedStage ? (
          <p>
            The applicant sees this
            {releasedAt ? `, released ${formatDayAndTime(releasedAt)}` : null}.
          </p>
        ) : (
          <>
            <p className="rv-pending">
              <strong>The applicant can’t see this yet.</strong>{' '}
              {releasedStage
                ? `They still see “${labels[releasedStage]}”.`
                : null}
              {isAdmin ? null : ' An admin releases it.'}
            </p>
            {isAdmin && isCurrentCycle ? (
              <Link href="/review/release" className="rv-link">
                Go to release
              </Link>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
