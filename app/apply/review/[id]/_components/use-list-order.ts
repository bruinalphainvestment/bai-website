'use client';

import { useSyncExternalStore } from 'react';

import type { ReviewRound } from '@/lib/portal/types';

import { queryToHash } from '../../_lib/address';
import { getOrder, subscribeToOrder } from '../../_lib/list-order';
import { useSearchText } from '../../_lib/search-text';

export type ListPlace = {
  /** The applicant on this page. */
  id: string;
  /**
   * The list as it is now, whatever name was searched for: the server doesn't
   * know. Empty when the applicant isn't in the current cycle.
   */
  order: string[];
  /** The list's filters, as a query string. */
  filters: string;
  /** The round to score when the officer comes here. Null after a decision. */
  round: ReviewRound | null;
  /** The filters name a stage, so the list has one round at most. */
  isOneRound: boolean;
};

/**
 * The list the officer came from: its ids in order, the round they are scoring,
 * and what follows its path.
 */
export function useListOrder({ id, order, filters, round }: ListPlace): {
  ids: string[];
  round: ReviewRound | null;
  search: string;
} {
  const search = filters + queryToHash(useSearchText());
  const frozen = useSyncExternalStore(
    subscribeToOrder,
    () => getOrder(search, id),
    () => null,
  );
  return { ids: order, round, ...frozen, search };
}
