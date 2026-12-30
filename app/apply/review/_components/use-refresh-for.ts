'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { hasUnsaved } from '../_lib/review-store';
import { useUnsaved } from './use-unsaved';

/**
 * Asks for the page again when it lacks saves that this tab knows of: Back and
 * a reload can both show one from before them. `findMissed` names those saves,
 * or gives an empty string, and must be the same function until its page is not.
 */
export function useRefreshFor(findMissed: () => string): void {
  const router = useRouter();
  const isUnsaved = useUnsaved();
  const askedFor = useRef('');

  useEffect(() => {
    // Asked again, because a draft may have been picked up since the render.
    if (isUnsaved || hasUnsaved()) return;
    const missed = findMissed();
    // Once for each save: the next page can come without it too, and a page can
    // also be newer than what this tab knows.
    if (!missed || missed === askedFor.current) return;
    askedFor.current = missed;
    router.refresh();
  }, [isUnsaved, findMissed, router]);
}
