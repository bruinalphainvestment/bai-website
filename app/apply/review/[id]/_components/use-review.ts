'use client';

import { useCallback, useSyncExternalStore } from 'react';

import type { MyReview } from '@/lib/portal/data/review';

import type { Content } from '../../_lib/draft';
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
  change: (patch: Partial<Content>) => void;
} {
  const local = useSyncExternalStore(
    subscribe,
    () => getLocal(target),
    () => null,
  );
  const { userId, applicationId, round } = target;
  const change = useCallback(
    (patch: Partial<Content>) =>
      edit({ userId, applicationId, round }, server, patch),
    [userId, applicationId, round, server],
  );
  return { entry: pickNewest(local, server), change };
}
