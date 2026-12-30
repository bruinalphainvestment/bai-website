'use client';

import { useState } from 'react';

import type { ListItem } from '../_lib/list';

export type Selection = {
  /** In the order shown. */
  selected: ListItem[];
  isSelected: (id: string) => boolean;
  select: (items: ListItem[], isSelected: boolean) => void;
  clear: () => void;
};

const NONE: ReadonlySet<string> = new Set();

/**
 * The applicants an officer ticked. Only ones on screen can be selected, so
 * another `scope`, which is the filters and the search, starts with none.
 */
export function useSelection(shown: ListItem[], scope: string): Selection {
  const [state, setState] = useState({ scope, ids: NONE });
  if (state.scope !== scope) setState({ scope, ids: NONE });

  return {
    selected: shown.filter(({ id }) => state.ids.has(id)),
    isSelected: (id) => state.ids.has(id),
    select: (items, isSelected) => {
      const ids = new Set(state.ids);
      for (const { id } of items) {
        if (isSelected) ids.add(id);
        else ids.delete(id);
      }
      setState({ scope, ids });
    },
    clear: () => setState({ scope, ids: NONE }),
  };
}
