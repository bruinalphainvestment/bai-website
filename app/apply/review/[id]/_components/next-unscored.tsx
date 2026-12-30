'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';

import { getLocal, subscribe } from '../../_lib/review-store';
import {
  countScored,
  findUnscored,
  nextAfter,
  type RoundIds,
} from '../_lib/progress';
import { focusNameOnArrival, LeavingIcon } from './applicant-bar';
import { useListOrder, type ListPlace } from './use-list-order';

export type Queue = {
  /** The next applicant to score, or the list when nobody else is left. */
  href: string;
  isDone: boolean;
  scored: number;
  total: number;
};

/** Who this officer scores next, and how far along they are in the list. */
export function useQueue(
  userId: string,
  place: ListPlace,
  roundIds: RoundIds,
): Queue {
  const { ids, search } = useListOrder(place);
  // As text, so that it only changes when the answer does.
  const unscored = useSyncExternalStore(
    subscribe,
    () =>
      findUnscored(roundIds, (applicationId, round) => {
        const local = getLocal({ userId, applicationId, round });
        return local !== null && local.score !== null;
      }).join(),
    () => findUnscored(roundIds, () => false).join(),
  ).split(',');
  const next = nextAfter(ids, unscored, place.id);
  return {
    href: `/review${next ? `/${next}` : ''}${search}`,
    isDone: next === null,
    ...countScored(ids, roundIds, unscored),
  };
}

/** The way on after a score. `isShort` is one word on a phone, beside the scores. */
export function NextUnscored({
  ref,
  queue: { href, isDone },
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
      onNavigate={() => {
        if (!isDone) focusNameOnArrival();
      }}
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
