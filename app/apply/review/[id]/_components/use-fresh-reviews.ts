'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { useUnsaved } from '../../_components/use-unsaved';
import { hasUnsaved } from '../../_lib/review-store';

/**
 * Asks the server for the reviews again when it has more to show: after a score,
 * and when the officer comes back to this tab. Never while something is unsaved.
 */
export function useFreshReviews(
  score: number | null,
  /** The officer's score when the page was made. */
  serverScore: number | null,
): void {
  const router = useRouter();

  // Saving a score is what lets this officer see the others, which only the
  // server can send.
  const isUnsaved = useUnsaved();
  const isBehind = !isUnsaved && score !== serverScore;
  useEffect(() => {
    if (isBehind) router.refresh();
  }, [isBehind, router]);

  // Notes typed on a phone show up on the laptop when the officer returns to it.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !hasUnsaved()) {
        router.refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [router]);
}
