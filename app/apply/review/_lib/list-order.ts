import type { ReviewRound } from '@/lib/portal/types';

import { KEY_PREFIX, tabStorage } from '../../_lib/tab-storage';

/**
 * The order of the list as the officer left it. Scoring someone re-sorts the
 * list, so "next" follows this copy, or it would lead somewhere unexpected.
 * It stays in this tab, and is gone when the tab closes or the officer signs out.
 */
type ListOrder = {
  /** The list's filters and search text, as they are in its address. */
  search: string;
  ids: string[];
  /**
   * The round being scored. Kept too, because moving the applicant on the page
   * must not take the officer to another one. Null: a decision, so none.
   */
  round: ReviewRound | null;
};

const KEY = `${KEY_PREFIX}review-order`;
const listeners = new Set<() => void>();
/** Undefined until it has been read from storage. */
let order: ListOrder | null | undefined;

export function subscribeToOrder(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The list as it was, or null when this applicant wasn't in it. */
export function getOrder(search: string, id: string): ListOrder | null {
  if (order === undefined) order = tabStorage.readJson(KEY) as ListOrder | null;
  return order?.search === search && order.ids.includes(id) ? order : null;
}

export function freezeOrder(next: ListOrder): void {
  order = next;
  tabStorage.write(KEY, JSON.stringify(next));
  for (const listener of listeners) listener();
}
