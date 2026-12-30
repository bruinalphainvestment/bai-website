'use client';

import { useSyncExternalStore } from 'react';

import type { ReviewRound } from '@/lib/portal/types';

import { applicantHref } from '../../_lib/address';
import { freezeOrder } from '../../_lib/list-order';
import { getLocal, subscribe } from '../../_lib/review-store';
import { focusNameOnArrival } from '../_lib/arrival';
import {
  isScoredHere,
  readQueue,
  type QueueState,
  type UnscoredIds,
} from '../_lib/queue';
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
  const { next, left } = JSON.parse(text) as QueueState;
  return {
    href: next ? applicantHref(next.id, next.round, search) : `/review${search}`,
    isDone: next === null,
    left,
    onNavigate: () => {
      if (!next) return;
      focusNameOnArrival();
      freezeOrder({ search, ids, round: next.round });
    },
  };
}
