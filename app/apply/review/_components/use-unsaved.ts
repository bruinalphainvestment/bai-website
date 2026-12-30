'use client';

import { useSyncExternalStore } from 'react';

import {
  getAttention,
  hasUnsaved,
  subscribe,
  type Attention,
} from '../_lib/review-store';

const NONE: Attention[] = [];

/** Whether a review isn't confirmed yet. Hold back `router.refresh()` until it is. */
export function useUnsaved(): boolean {
  return useSyncExternalStore(subscribe, hasUnsaved, () => false);
}

/** This officer's reviews that need them, except the one they are looking at. */
export function useAttention(userId: string): Attention[] {
  const all = useSyncExternalStore(subscribe, getAttention, () => NONE);
  return all.filter(
    ({ target, isOnScreen }) => target.userId === userId && !isOnScreen,
  );
}
