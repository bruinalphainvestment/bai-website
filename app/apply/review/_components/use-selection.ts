'use client';

import { useState } from 'react';

import type { ListItem } from '../_lib/list';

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

type State = {
  /** By id: the applicant as they were when the officer ticked them. */
  ticks: ReadonlyMap<string, ListItem>;
  dropped: ListItem[];
};

const NOTHING: State = { ticks: new Map(), dropped: [] };

/** The same state when every tick still holds. */
export function dropStale(state: State, items: ListItem[]): State {
  if (state.ticks.size === 0) return state;
  const stageNow = new Map(items.map(({ id, stage }) => [id, stage]));
  const isStale = ({ id, stage }: ListItem) => stageNow.get(id) !== stage;
  const stale = [...state.ticks.values()].filter(isStale);
  if (stale.length === 0) return state;
  return {
    ticks: new Map([...state.ticks].filter(([, item]) => !isStale(item))),
    dropped: [...state.dropped, ...stale],
  };
}

/**
 * The applicants an officer ticked, among every applicant of the cycle, so that
 * a tick outlasts a search or a filter that hides its row. A tick is an
 * applicant and a stage: when the list updates and the stage is another one,
 * moving them would undo what another officer did, so the tick goes.
 */
export function useSelection(items: ListItem[]): Selection {
  const [stored, setState] = useState(NOTHING);
  const state = dropStale(stored, items);
  if (state !== stored) setState(state);

  return {
    selected: items.filter(({ id }) => state.ticks.has(id)),
    dropped: state.dropped,
    isSelected: (id) => state.ticks.has(id),
    select: (changed, isSelected) => {
      const ticks = new Map(state.ticks);
      for (const item of changed) {
        if (isSelected) ticks.set(item.id, item);
        else ticks.delete(item.id);
      }
      setState({
        ticks,
        dropped: state.dropped.filter(({ id }) => !ticks.has(id)),
      });
    },
    clear: () => setState(NOTHING),
    dismissDropped: () => setState({ ...state, dropped: [] }),
  };
}
