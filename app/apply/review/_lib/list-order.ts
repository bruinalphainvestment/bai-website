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

const KEY = 'bai-review-order';
const listeners = new Set<() => void>();
let order: ListOrder | null | undefined;

export function subscribeToOrder(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The ids as they were, or null when this applicant wasn't in that list. */
export function getOrder(search: string, id: string): string[] | null {
  if (order === undefined) {
    try {
      order = JSON.parse(
        sessionStorage.getItem(KEY) ?? 'null',
      ) as ListOrder | null;
    } catch {
      order = null;
    }
  }
  return order?.search === search && order.ids.includes(id) ? order.ids : null;
}

export function freezeOrder(next: ListOrder): void {
  order = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage is off, so a reload takes the order the list has then.
  }
  for (const listener of listeners) listener();
}
