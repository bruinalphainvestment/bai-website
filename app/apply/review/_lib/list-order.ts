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
};

const KEY = `${KEY_PREFIX}review-order`;
const listeners = new Set<() => void>();
/** Undefined until it has been read from storage. */
let order: ListOrder | null | undefined;

export function subscribeToOrder(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The ids as they were, or null when this applicant wasn't in that list. */
export function getOrder(search: string, id: string): string[] | null {
  if (order === undefined) order = tabStorage.readJson(KEY) as ListOrder | null;
  return order?.search === search && order.ids.includes(id) ? order.ids : null;
}

export function freezeOrder(next: ListOrder): void {
  order = next;
  tabStorage.write(KEY, JSON.stringify(next));
  for (const listener of listeners) listener();
}
