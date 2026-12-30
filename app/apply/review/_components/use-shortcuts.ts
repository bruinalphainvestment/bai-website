'use client';

import { useEffect, useEffectEvent } from 'react';

import { isShortcut } from '../_lib/shortcuts';

/**
 * What the keys of this page do, for as long as the component is on it. An
 * action that returns false leaves the key press to the browser.
 */
export function useShortcuts(
  actions: Record<string, () => boolean | void>,
): void {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const action = actions[event.key];
    if (!action || !isShortcut(event)) return;
    if (action() !== false) event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
