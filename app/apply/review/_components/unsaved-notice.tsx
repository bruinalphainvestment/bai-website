'use client';

import Link from 'next/link';
import { useEffect, useSyncExternalStore } from 'react';

import {
  getFailed,
  subscribe,
  watchPage,
  type ReviewTarget,
} from '../_lib/review-store';

const NONE: ReviewTarget[] = [];

/**
 * Says so when a review from a page the officer has already left didn't save.
 * Also keeps the page-closing safety net in place on every officers' page.
 */
export function UnsavedNotice({ applicationId }: { applicationId?: string }) {
  const failed = useSyncExternalStore(subscribe, getFailed, () => NONE);
  useEffect(() => watchPage(), []);

  const elsewhere = [
    ...new Set(
      failed
        .map((target) => target.applicationId)
        .filter((id) => id !== applicationId),
    ),
  ];
  const [first] = elsewhere;
  if (!first) return null;
  return (
    <div role="alert" className="rv-notice rv-small mb-4" data-tone="bad">
      {elsewhere.length === 1
        ? 'Your review of one applicant is not saved yet. '
        : `Your reviews of ${elsewhere.length} applicants are not saved yet. `}
      Keep this tab open.{' '}
      <Link href={`/review/${first}`} className="ap-link">
        {elsewhere.length === 1 ? 'Open it' : 'Open the first'}
      </Link>
    </div>
  );
}
