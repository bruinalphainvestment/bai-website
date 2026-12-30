/**
 * The applicant list: who is in it, and in what order. Pure, and used by the
 * list in the browser and, for someone who didn't come from the list, by
 * "previous" and "next" on the server, so both agree.
 */
import type { ApplicationListItem } from '@/lib/portal/data/applicants';
import { recordOf } from '@/lib/portal/record';
import { roundFor } from '@/lib/portal/stages';
import { STAGES, type ReviewRound, type Stage } from '@/lib/portal/types';

import {
  EVERYONE,
  filtersToSearch,
  queryToHash,
  type Filters,
  type Sort,
} from './address';
import { isUnscored, shownRound, type RoundView } from './rounds';

export type ListItem = Omit<ApplicationListItem, 'rounds'> & {
  /** "Junior, Economics": the answers marked for the list. Can be empty. */
  facts: string;
  rounds: Record<ReviewRound, RoundView>;
};

export function isReleased(item: Pick<ListItem, 'stage' | 'releasedStage'>) {
  return item.stage === item.releasedStage;
}

function matches(
  item: ListItem,
  { unscored }: Pick<Filters, 'unscored'>,
  query: string,
): boolean {
  const text = query.trim().toLowerCase();
  if (
    text &&
    !item.name.toLowerCase().includes(text) &&
    !item.email.toLowerCase().includes(text)
  ) {
    return false;
  }
  return !unscored || isUnscored(item);
}

function compare(a: ListItem, b: ListItem, sort: Sort): number {
  switch (sort) {
    case 'submitted':
      return b.submittedAt.localeCompare(a.submittedAt);
    case 'name':
      return a.name.localeCompare(b.name);
    default: {
      // Highest first. No score, or a hidden average, goes last.
      const scoreOf = (item: ListItem) =>
        item.rounds[shownRound(item)][sort] ?? 0;
      return scoreOf(b) - scoreOf(a);
    }
  }
}

/** `query` is part of a name or email. */
export function selectItems(
  items: ListItem[],
  filters: Filters,
  query = '',
): ListItem[] {
  return items
    .filter(
      (item) =>
        matches(item, filters, query) &&
        (!filters.stage || item.stage === filters.stage),
    )
    .sort(
      (a, b) =>
        compare(a, b, filters.sort) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}

export type StageCounts = { all: number; byStage: Record<Stage, number> };

/** How many of the applicants the other filters leave are in each stage. */
export function countStages(
  items: ListItem[],
  filters: Filters,
  query = '',
): StageCounts {
  const matching = items.filter((item) => matches(item, filters, query));
  const count = (stage: Stage) =>
    matching.filter((item) => item.stage === stage).length;
  return {
    all: matching.length,
    byStage: recordOf(STAGES, count),
  };
}

/** Someone to score, and the list to go on in from there. */
export type StartingPoint = {
  id: string;
  round: ReviewRound;
  /** The list's filters and search text, as they are in its address. */
  search: string;
  ids: string[];
};

/**
 * Where this officer goes on reviewing: the first applicant without their score
 * in the list as it is shown, or in the whole list when it shows none. That
 * applicant's round is the one they score first. Null when they have scored
 * everyone.
 */
export function nextUnscored(
  items: ListItem[],
  filters: Filters,
  query = '',
): StartingPoint | null {
  const lists: [Filters, string][] = [
    [filters, query],
    [{ ...filters, ...EVERYONE }, ''],
  ];
  for (const [listFilters, listQuery] of lists) {
    const list = selectItems(items, listFilters, listQuery);
    const next = list.find(isUnscored);
    const round = next && roundFor(next.stage);
    if (next && round) {
      return {
        id: next.id,
        round,
        search: filtersToSearch(listFilters) + queryToHash(listQuery),
        ids: list.map(({ id }) => id),
      };
    }
  }
  return null;
}

/**
 * The ids of the filtered list, in order, with this applicant in it even when
 * they don't match. Empty when they aren't among `items`.
 */
export function orderAround(
  items: ListItem[],
  filters: Filters,
  id: string,
): string[] {
  const matching = new Set(selectItems(items, filters).map((item) => item.id));
  const ids = selectItems(items, { ...filters, ...EVERYONE })
    .map((item) => item.id)
    .filter((one) => one === id || matching.has(one));
  return ids.includes(id) ? ids : [];
}
