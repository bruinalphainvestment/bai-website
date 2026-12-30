import type { ReleaseResult } from '@/lib/portal/data/release';
import { count } from '@/lib/portal/format';

import { SkippedApplicants } from '../../_components/skipped-applicants';
import type { Group } from './group-picker';

/** The names and stages come from what was on screen when it was released. */
export type Outcome = { result: ReleaseResult; groups: Group[] };

export function OutcomeReport({
  outcome: { result, groups },
  isEmailSetUp,
}: {
  outcome: Outcome;
  isEmailSetUp: boolean;
}) {
  const released = new Set(result.released);
  return (
    <div className="rv-notice mb-8 space-y-2">
      <h2 className="font-semibold">
        {released.size === 0
          ? 'No decisions were released.'
          : `Released to ${count(released.size, 'applicant')}.`}
        {released.size > 0 && isEmailSetUp ? ' Emails are being sent.' : null}
      </h2>
      {released.size > 0 ? (
        <ul>
          {groups.map(({ stage, copy, applicants }) => {
            const done = applicants.filter(({ id }) => released.has(id));
            return done.length > 0 ? (
              <li key={stage} className="wrap-anywhere">
                {copy.label}: {done.map(({ name }) => name).join(', ')}
              </li>
            ) : null;
          })}
        </ul>
      ) : null}
      <SkippedApplicants
        label="Not released"
        skipped={result.skipped}
        applicants={groups.flatMap(({ applicants }) => applicants)}
      />
    </div>
  );
}
