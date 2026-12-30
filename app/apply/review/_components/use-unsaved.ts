'use client';

import { useSyncExternalStore } from 'react';

import { hasUnsaved, subscribe } from '../_lib/review-store';

/** Whether a review isn't confirmed yet. Hold back `router.refresh()` until it is. */
export function useUnsaved(): boolean {
  return useSyncExternalStore(subscribe, hasUnsaved, () => false);
}
