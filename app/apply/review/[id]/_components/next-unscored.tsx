'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';

import type { ReviewRound } from '@/lib/portal/types';

import { queueHref } from '../../_lib/list';
import { freezeOrder } from '../../_lib/list-order';
import { getLocal, subscribe } from '../../_lib/review-store';
import { isScoredHere, readQueue, type UnscoredIds } from '../_lib/progress';
import { focusNameOnArrival, LeavingIcon } from './applicant-bar';
import { useListOrder, type ListPlace } from './use-list-order';

export type Queue = {
  /** The next applicant to score, or the list when nobody else is left. */
  href: string;
  isDone: boolean;
  /** How many this officer still has to score in this round. */
  left: number;
  /** For when the officer goes there. */
  onNavigate: () => void;
};

/** Who this officer scores next, and how many are left in the round. */
export function useQueue(
  userId: string,
  place: ListPlace,
  unscoredIds: UnscoredIds,
  idsReadAt: string,
): Queue {
  const { ids, round, search } = useListOrder(place);
  const { id, isOneRound } = place;
  const read = (hasScoreHere: (id: string, round: ReviewRound) => boolean) =>
    readQueue({ id, ids, round, isOneRound }, unscoredIds, hasScoreHere);
  // As text, so that it only changes when the answer does.
  const text = useSyncExternalStore(
    subscribe,
    () =>
      JSON.stringify(
        read((applicationId, one) =>
          isScoredHere(
            getLocal({ userId, applicationId, round: one }),
            idsReadAt,
          ),
        ),
      ),
    () => JSON.stringify(read(() => false)),
  );
  const { next, left } = JSON.parse(text) as ReturnType<typeof readQueue>;
  return {
    href: next ? queueHref(next.id, next.round, search) : `/review${search}`,
    isDone: next === null,
    left,
    onNavigate: () => {
      if (!next) return;
      focusNameOnArrival();
      freezeOrder({ search, ids, round: next.round });
    },
  };
}

/** The way on after a score. `isShort` is one word on a phone, beside the scores. */
export function NextUnscored({
  ref,
  queue: { href, isDone, onNavigate },
  isShort = false,
}: {
  ref?: React.Ref<HTMLAnchorElement>;
  queue: Queue;
  isShort?: boolean;
}) {
  const [word, rest] = isDone
    ? ['Back', 'to applicants']
    : ['Next', 'unscored'];
  return (
    <Link
      ref={ref}
      href={href}
      prefetch={false}
      aria-keyshortcuts="n"
      className="rv-button rv-button-primary shrink-0"
      onNavigate={onNavigate}
    >
      <LeavingIcon>
        {word}
        <span className={isShort ? 'max-sm:sr-only' : undefined}> {rest}</span>
      </LeavingIcon>
      {isShort ? null : (
        <kbd className="rv-key" aria-hidden>
          n
        </kbd>
      )}
    </Link>
  );
}
