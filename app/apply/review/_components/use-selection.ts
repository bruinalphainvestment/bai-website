'use client';

import { useState } from 'react';

import type { ListItem } from '../_lib/list';

export type Selection = {
  /** In the order shown, each still in the stage it had when it was ticked. */
  selected: ListItem[];
  /** Ticked, and then moved by someone else or no longer in the list. */
  dropped: ListItem[];
  isSelected: (id: string) => boolean;
  select: (items: ListItem[], isSelected: boolean) => void;
  clear: () => void;
  dismissDropped: () => void;
};

type State = {
  scope: string;
  /** By id: the applicant as they were when the officer ticked them. */
  ticks: ReadonlyMap<string, ListItem>;
  dropped: ListItem[];
};

const nothing = (scope: string): State => ({
  scope,
  ticks: new Map(),
  dropped: [],
});

/** The same state when every tick still holds. */
function dropStale(state: State, shown: ListItem[]): State {
  if (state.ticks.size === 0) return state;
  const stageNow = new Map(shown.map(({ id, stage }) => [id, stage]));
  const isStale = ({ id, stage }: ListItem) => stageNow.get(id) !== stage;
  const stale = [...state.ticks.values()].filter(isStale);
  if (stale.length === 0) return state;
  return {
    ...state,
    ticks: new Map([...state.ticks].filter(([, item]) => !isStale(item))),
    dropped: [...state.dropped, ...stale],
  };
}

/**
 * The applicants an officer ticked. Only ones on screen can be selected, so
 * another `scope`, which is the filters and the search, starts with none. A tick
 * is an applicant and a stage: when the list updates and the stage is another
 * one, moving them would undo what another officer did, so the tick goes.
 */
export function useSelection(shown: ListItem[], scope: string): Selection {
  const [stored, setState] = useState(() => nothing(scope));
  const state =
    stored.scope === scope ? dropStale(stored, shown) : nothing(scope);
  if (state !== stored) setState(state);

  return {
    selected: shown.filter(({ id }) => state.ticks.has(id)),
    dropped: state.dropped,
    isSelected: (id) => state.ticks.has(id),
    select: (items, isSelected) => {
      const ticks = new Map(state.ticks);
      for (const item of items) {
        if (isSelected) ticks.set(item.id, item);
        else ticks.delete(item.id);
      }
      setState({
        scope,
        ticks,
        dropped: state.dropped.filter(({ id }) => !ticks.has(id)),
      });
    },
    clear: () => setState(nothing(scope)),
    dismissDropped: () => setState({ ...state, dropped: [] }),
  };
}
