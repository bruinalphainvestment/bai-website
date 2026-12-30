'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';

import { formatDayAndTime } from '@/lib/portal/format';
import type { StageLabels } from '@/lib/portal/stages';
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
  userId,
}: {
  applicationId: string;
  stage: Stage;
  releasedStage: Stage | null;
  releasedAt: string | null;
  labels: StageLabels;
  isAdmin: boolean;
  /** Only the current cycle can be released. */
  isCurrentCycle: boolean;
  userId: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [chosen, setChosen] = useState(stage);
  const [error, setError] = useState<string | null>(null);

  const change = (next: Stage) => {
    setChosen(next);
    setError(null);
    startTransition(async () => {
      try {
        const result = await setStageAction({
          account: userId,
          applicationId,
          stage,
          to: next,
        });
        if (result.ok) return;
        setError(
          result.reason === 'changed'
            ? `Another officer moved this applicant to ${labels[result.stage]}. Review the change, then select a stage again.`
            : 'The stage was not saved. Reload the page before trying again.',
        );
      } catch {
        setError(
          'The stage was not saved. Check your connection and select it again.',
        );
      }
    });
  };

  return (
    <section aria-labelledby="stage-heading" className="rv-section">
      <h2 id="stage-heading" className="mb-1.5 font-semibold">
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
      <div id="stage-visibility" aria-live="polite" className="rv-small mt-2">
        {error ? <p className="ap-error-text font-semibold">{error}</p> : null}
        {isPending ? (
          <p className="ap-muted">Saving</p>
        ) : stage === releasedStage ? (
          <p className="ap-muted">
            Visible to the applicant
            {releasedAt ? ` since ${formatDayAndTime(releasedAt)}` : null}.
          </p>
        ) : (
          <>
            <p>Not visible to the applicant until released.</p>
            {releasedStage ? (
              <p className="ap-muted">
                The applicant sees “{labels[releasedStage]}”.
              </p>
            ) : null}
            {isAdmin && isCurrentCycle ? (
              <Link href="/review/release" className="rv-link">
                Go to Release
              </Link>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
