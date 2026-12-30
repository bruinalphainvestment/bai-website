import Link from 'next/link';

import type { ReleaseResult } from '@/lib/portal/data/release';
import { people } from '@/lib/portal/format';

import type { Group } from './group-picker';

/** The names and stages come from what was on screen when it was released. */
export type Outcome = { result: ReleaseResult; groups: Group[] };

const SKIPPED: Record<ReleaseResult['skipped'][number]['reason'], string> = {
  changed: 'changed since you looked. Another officer moved them.',
  alreadyReleased: 'already released, so nothing changed.',
  missing: 'no longer in this cycle.',
};

export function OutcomeReport({
  outcome: { result, groups },
  isEmailSetUp,
}: {
  outcome: Outcome;
  isEmailSetUp: boolean;
}) {
  const names = new Map(
    groups.flatMap((group) => group.people.map(({ id, name }) => [id, name])),
  );
  const released = new Set(result.released);
  const { skipped } = result;
  return (
    <div className="rv-notice mb-8 space-y-3">
      <h2 className="font-semibold">
        {released.size === 0
          ? 'Nobody was released.'
          : `Released to ${people(released.size)}.`}
      </h2>
      {released.size > 0 ? (
        <>
          <ul>
            {groups.map(({ stage, copy, people: ready }) => {
              const done = ready.filter(({ id }) => released.has(id));
              return done.length > 0 ? (
                <li key={stage} className="wrap-anywhere">
                  {copy.label}: {done.map(({ name }) => name).join(', ')}
                </li>
              ) : null;
            })}
          </ul>
          <p>
            {isEmailSetUp
              ? 'Their emails are going out now.'
              : 'No email was sent, because email is not set up on this site yet.'}
          </p>
        </>
      ) : null}
      {skipped.length > 0 ? (
        <div>
          <h3 className="font-semibold">
            {`${people(skipped.length)} ${skipped.length === 1 ? 'was' : 'were'} skipped`}
          </h3>
          <ul>
            {skipped.map(({ applicationId, reason }) => (
              <li key={applicationId}>
                <Link
                  href={`/review/${applicationId}`}
                  prefetch={false}
                  className="ap-link"
                >
                  {names.get(applicationId) ?? 'An applicant'}
                </Link>
                : {SKIPPED[reason]}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
