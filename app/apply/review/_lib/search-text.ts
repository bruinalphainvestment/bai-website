'use client';

import { useEffect, useSyncExternalStore } from 'react';

import { queryFromHash } from './address';

/**
 * The name or email an officer searches for. It is personal, so it is in the
 * address after the `#`, which browsers keep to themselves: the server, and its
 * request logs, never get it. Back, a reload and a copied link still have it.
 */
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

export function readSearchText(): string {
  return queryFromHash(window.location.hash);
}

/** Changes the address without loading anything. */
export function replaceAddress(address: string): void {
  window.history.replaceState(null, '', address);
  notify();
}

/** Empty in the server's HTML and until the page has started. */
export function useSearchText(): string {
  // Following a link to the same page changes the address without an event.
  useEffect(notify);
  return useSyncExternalStore(subscribe, readSearchText, () => '');
}
