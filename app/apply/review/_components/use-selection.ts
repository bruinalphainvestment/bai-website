'use client';

import type { ListItem } from '../_lib/list';
import { NO_TICKS, withTicks } from '../_lib/ticks';
import { useTicks } from './use-ticks';

export type Selection = {
  /** In the order of `items`, each still in the stage it had when it was ticked. */
  selected: ListItem[];
  /** Ticked, and then moved by someone else or no longer in the cycle. */
  dropped: ListItem[];
  isSelected: (id: string) => boolean;
  select: (items: ListItem[], isSelected: boolean) => void;
  clear: () => void;
  dismissDropped: () => void;
};

/**
 * The applicants an officer ticked, among every applicant of the cycle, so that
 * a tick outlasts a search or a filter that hides its row.
 */
export function useSelection(items: ListItem[]): Selection {
  const [ticks, setTicks] = useTicks(items);
  const { ticked, dropped } = ticks;
  return {
    selected: items.filter(({ id }) => ticked.has(id)),
    dropped,
    isSelected: (id) => ticked.has(id),
    select: (changed, isSelected) => {
      const next = withTicks(ticks, changed, isSelected);
      setTicks({
        ...next,
        dropped: dropped.filter(({ id }) => !next.ticked.has(id)),
      });
    },
    clear: () => setTicks(NO_TICKS),
    dismissDropped: () => setTicks({ ticked, dropped: [] }),
  };
}
