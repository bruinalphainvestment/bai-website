'use client';

import Link from 'next/link';
import { useEffect } from 'react';

import { ROUND_LABELS } from '@/lib/portal/stages';

import { onSignOut } from '../../_lib/sign-out';
import {
  forgetDrafts,
  restoreDrafts,
  saveDrafts,
  watchPage,
  type ReviewTarget,
} from '../_lib/review-store';
import { showRound } from '../_lib/show-round';
import { useAttention } from './use-unsaved';

/**
 * Says so when a review that isn't on screen didn't save, or met a second
 * version. Being on every officers' page, it also picks up drafts that were left
 * behind, and saves before the page closes or the officer signs out.
 */
export function UnsavedNotice({
  userId,
  applicationId,
}: {
  userId: string;
  /** The applicant on this page, whose other rounds are a click away. */
  applicationId?: string;
}) {
  const attention = useAttention(userId);
  useEffect(() => watchPage(), []);
  useEffect(() => {
    restoreDrafts(userId);
    return onSignOut({
      save: () => saveDrafts(userId),
      clear: () => forgetDrafts(userId),
    });
  }, [userId]);

  const targetsOf = (wanted: 'unsaved' | 'check') =>
    attention.flatMap(({ kind, target }) => (kind === wanted ? [target] : []));
  const unsaved = targetsOf('unsaved');
  const toCheck = targetsOf('check');

  const describe = ({ applicationId: id, round }: ReviewTarget) =>
    `${ROUND_LABELS[round].toLowerCase()} review of ${id === applicationId ? 'this' : 'one'} applicant`;

  return (
    <>
      {unsaved[0] ? (
        <div role="alert" className="rv-notice rv-small mb-4" data-tone="bad">
          {unsaved.length === 1
            ? `Your ${describe(unsaved[0])} is not saved yet. `
            : `${unsaved.length} of your reviews are not saved yet. `}
          Keep this tab open.{' '}
          <Openers targets={unsaved} applicationId={applicationId} />
        </div>
      ) : null}
      {toCheck[0] ? (
        <div role="alert" className="rv-notice rv-small mb-4">
          {toCheck.length === 1
            ? `Your ${describe(toCheck[0])} was changed in two places. Choose which version to keep. `
            : `${toCheck.length} of your reviews were changed in two places. Choose which versions to keep. `}
          <Openers targets={toCheck} applicationId={applicationId} />
        </div>
      ) : null}
    </>
  );
}

/** Numbers, because this page may not know the names. */
function Openers({
  targets,
  applicationId,
}: {
  targets: ReviewTarget[];
  applicationId?: string;
}) {
  return targets.map(({ applicationId: id, round }, index) => {
    const label = `Open review${targets.length === 1 ? '' : ` ${index + 1}`}`;
    return (
      <span key={`${id}/${round}`}>
        {index > 0 ? ', ' : null}
        {id === applicationId ? (
          <button
            type="button"
            className="ap-link cursor-pointer"
            onClick={() => showRound(round)}
          >
            {label}
          </button>
        ) : (
          <Link
            href={`/review/${id}?round=${round}`}
            prefetch={false}
            className="ap-link"
          >
            {label}
          </Link>
        )}
      </span>
    );
  });
}
