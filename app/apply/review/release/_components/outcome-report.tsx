import Link from 'next/link';

import type { ReleaseResult } from '@/lib/portal/data/release';
import { count } from '@/lib/portal/format';

import type { Group } from './group-picker';

/** The names and stages come from what was on screen when it was released. */
export type Outcome = { result: ReleaseResult; groups: Group[] };

const SKIPPED: Record<ReleaseResult['skipped'][number]['reason'], string> = {
  changed: 'moved by another officer',
  alreadyReleased: 'already released',
  missing: 'no longer available',
};

export function OutcomeReport({
  outcome: { result, groups },
  isEmailSetUp,
}: {
  outcome: Outcome;
  isEmailSetUp: boolean;
}) {
  const names = new Map(
    groups.flatMap((group) =>
      group.applicants.map(({ id, name }) => [id, name]),
    ),
  );
  const released = new Set(result.released);
  const { skipped } = result;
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
      {skipped.length > 0 ? (
        <p className="wrap-anywhere">
          Not released:{' '}
          {skipped.map(({ applicationId, reason }, index) => (
            <span key={applicationId}>
              {index > 0 ? ', ' : null}
              <Link
                href={`/review/${applicationId}`}
                prefetch={false}
                className="ap-link"
              >
                {names.get(applicationId)}
              </Link>{' '}
              ({SKIPPED[reason]})
            </span>
          ))}
          .
        </p>
      ) : null}
    </div>
  );
}
