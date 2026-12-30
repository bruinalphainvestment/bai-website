'use client';

import { useSyncExternalStore } from 'react';

const KEY = 'bai-review-resume';
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isHidden(): boolean {
  try {
    return localStorage.getItem(KEY) === 'hidden';
  } catch {
    return false;
  }
}

function setHidden(hidden: boolean): void {
  try {
    localStorage.setItem(KEY, hidden ? 'hidden' : 'shown');
  } catch {
    // Storage is off, so it stays as it was.
  }
  for (const listener of listeners) listener();
}

/** Whether the officer put the resume away, from one applicant to the next. */
export function useResumePane(): [boolean, (hidden: boolean) => void] {
  return [useSyncExternalStore(subscribe, isHidden, () => false), setHidden];
}
