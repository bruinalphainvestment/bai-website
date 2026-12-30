'use client';

import { useSyncExternalStore } from 'react';

import { queryToHash } from '../../_lib/list';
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
};

/** The list the officer came from: its ids in order, and what follows its path. */
export function useListOrder({ id, order, filters }: ListPlace): {
  ids: string[];
  search: string;
} {
  const search = filters + queryToHash(useSearchText());
  const frozen = useSyncExternalStore(
    subscribeToOrder,
    () => getOrder(search, id),
    () => null,
  );
  return { ids: frozen ?? order, search };
}
