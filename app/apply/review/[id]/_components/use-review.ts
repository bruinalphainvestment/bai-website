'use client';

import { useCallback, useSyncExternalStore } from 'react';

import type { MyReview } from '../../_lib/load';
import {
  edit,
  getLocal,
  pickNewest,
  subscribe,
  type ReviewEntry,
  type ReviewTarget,
} from '../../_lib/review-store';

/** This officer's review as it stands: what this tab has, or else what the server had. */
export function useReview(
  target: ReviewTarget,
  server: MyReview | null,
): {
  entry: ReviewEntry;
  change: (patch: { score?: number | null; notes?: string }) => void;
} {
  const local = useSyncExternalStore(
    subscribe,
    () => getLocal(target),
    () => null,
  );
  const { userId, applicationId, round } = target;
  const change = useCallback(
    (patch: { score?: number | null; notes?: string }) => {
      const current = { userId, applicationId, round };
      // Read again here, so two changes in a row build on each other.
      edit(current, pickNewest(getLocal(current), server), patch);
    },
    [userId, applicationId, round, server],
  );
  return { entry: pickNewest(local, server), change };
}
