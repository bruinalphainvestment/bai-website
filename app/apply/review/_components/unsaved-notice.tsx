'use client';

import Link from 'next/link';
import { useEffect, useSyncExternalStore } from 'react';

import { onSignOut } from '../../_components/sign-out';
import {
  forgetDrafts,
  getAttention,
  restoreDrafts,
  saveDrafts,
  subscribe,
  watchPage,
  type Attention,
} from '../_lib/review-store';

const NONE: Attention[] = [];

/**
 * Says so when a review on another page didn't save, or met a second version.
 * Being on every officers' page, it also picks up drafts that were left behind,
 * and saves before the page closes or the officer signs out.
 */
export function UnsavedNotice({
  userId,
  applicationId,
}: {
  userId: string;
  /** The applicant on this page, who needs no link. */
  applicationId?: string;
}) {
  const attention = useSyncExternalStore(subscribe, getAttention, () => NONE);
  useEffect(() => watchPage(), []);
  useEffect(() => {
    restoreDrafts(userId);
    return onSignOut({
      save: () => saveDrafts(userId),
      clear: () => forgetDrafts(userId),
    });
  }, [userId]);

  const idsOf = (kind: Attention['kind']) => [
    ...new Set(
      attention
        .filter(
          (one) =>
            one.kind === kind &&
            one.target.userId === userId &&
            one.target.applicationId !== applicationId,
        )
        .map(({ target }) => target.applicationId),
    ),
  ];
  const unsaved = idsOf('unsaved');
  const toCheck = idsOf('check').filter((id) => !unsaved.includes(id));

  return (
    <>
      {unsaved.length > 0 ? (
        <div role="alert" className="rv-notice rv-small mb-4" data-tone="bad">
          {unsaved.length === 1
            ? 'Your review of one applicant is not saved yet. '
            : `Your reviews of ${unsaved.length} applicants are not saved yet. `}
          Keep this tab open. <OpenLinks ids={unsaved} />
        </div>
      ) : null}
      {toCheck.length > 0 ? (
        <div role="alert" className="rv-notice rv-small mb-4">
          {toCheck.length === 1
            ? 'You changed your review of one applicant in two places. Check what it says now. '
            : `You changed your reviews of ${toCheck.length} applicants in two places. Check what they say now. `}
          <OpenLinks ids={toCheck} />
        </div>
      ) : null}
    </>
  );
}

/** Numbers, because this page may not know the names. */
function OpenLinks({ ids }: { ids: string[] }) {
  return ids.map((id, index) => (
    <span key={id}>
      {index > 0 ? ', ' : null}
      <Link href={`/review/${id}`} prefetch={false} className="ap-link">
        {ids.length === 1 ? 'Open it' : `Open number ${index + 1}`}
      </Link>
    </span>
  ));
}
