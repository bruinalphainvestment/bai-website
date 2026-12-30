/**
 * The applicant list: its filters, their place in the URL, and the order. Pure,
 * and used by the list in the browser and, for someone who didn't come from
 * the list, by "previous" and "next" on the server, so both agree.
 */
import type { ApplicationListItem } from '@/lib/portal/data/applicants';
import { recordOf } from '@/lib/portal/record';
import {
  REVIEW_ROUNDS,
  STAGES,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

import { isUnscored, roundFor, shownRound } from './queue';

export const ROUND_LABELS: Record<ReviewRound, string> = {
  application: 'Application',
  coffeeChat: 'Coffee chat',
  finalRound: 'Interview',
};

/** One round of one applicant, as this officer may see it. */
export type RoundView = {
  myScore: number | null;
  /** How many officers scored, this one included. */
  scores: number;
  /** Null when nobody scored, and when it is hidden. */
  average: number | null;
  /** Others scored and this officer hasn't, so the average stays on the server. */
  isHidden: boolean;
};

export type ListItem = Omit<ApplicationListItem, 'rounds'> & {
  /** "Junior, Economics": the answers marked for the list. Can be empty. */
  facts: string;
  rounds: Record<ReviewRound, RoundView>;
};

export function isReleased(item: Pick<ListItem, 'stage' | 'releasedStage'>) {
  return item.stage === item.releasedStage;
}

export const SORTS = ['submitted', 'name', 'myScore', 'average'] as const;
export type Sort = (typeof SORTS)[number];

/** All but the searched name or email, which the server must not get. */
export type Filters = {
  stage: Stage | null;
  /** Only applicants this officer still has to score. */
  unscored: boolean;
  sort: Sort;
  /** Averages before scoring. The server ignores it for anyone but an admin. */
  showAverages: boolean;
};

function oneOf<T extends string>(
  values: readonly T[],
  value: string | null,
): T | null {
  return values.find((known) => known === value) ?? null;
}

export function parseFilters(params: URLSearchParams): Filters {
  // Older addresses name a round in `sort` and `todo`.
  const sort = oneOf([...SORTS, ...REVIEW_ROUNDS], params.get('sort'));
  return {
    stage: oneOf(STAGES, params.get('stage')),
    unscored:
      params.get('unscored') === '1' ||
      oneOf(REVIEW_ROUNDS, params.get('todo')) !== null,
    sort: oneOf(SORTS, sort) ?? (sort ? 'average' : 'submitted'),
    showAverages: params.get('averages') === 'shown',
  };
}

/** `?stage=applied`, or an empty string when nothing is filtered. */
export function filtersToSearch(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.stage) params.set('stage', filters.stage);
  if (filters.unscored) params.set('unscored', '1');
  if (filters.sort !== 'submitted') params.set('sort', filters.sort);
  if (filters.showAverages) params.set('averages', 'shown');
  const search = params.toString();
  return search && `?${search}`;
}

/** `#q=ann`, or an empty string. See `search-text.ts` for why it isn't a parameter. */
export function queryToHash(query: string): string {
  const text = query.trim();
  return text && `#${new URLSearchParams({ q: text })}`;
}

export function queryFromHash(hash: string): string {
  // Next writes the hash twice, `#q=ann#q=ann`, for a page it has cached. A `#`
  // in the text itself is encoded.
  const [, first] = hash.split('#');
  return (new URLSearchParams(first).get('q') ?? '').slice(0, 200);
}

/**
 * To the next applicant in a round. The address names the round: someone who was
 * moved a moment ago must not get this score for another one. `search` is the
 * list's filters and search text.
 */
export function queueHref(
  id: string,
  round: ReviewRound,
  search: string,
): string {
  // A `#` in the search text itself is encoded.
  const [filters, hash] = search.split('#');
  const params = new URLSearchParams(filters);
  params.set('round', round);
  return `/review/${id}?${params}${hash ? `#${hash}` : ''}`;
}

/** What a page gets as `searchParams`. A repeated parameter counts once. */
export function toParams(
  searchParams: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(name, first);
  }
  return params;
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

/** How many of the applicants the other filters leave are in each stage. */
export function countStages(
  items: ListItem[],
  filters: Filters,
  query = '',
): { all: number; byStage: Record<Stage, number> } {
  const matching = items.filter((item) => matches(item, filters, query));
  const count = (stage: Stage) =>
    matching.filter((item) => item.stage === stage).length;
  return {
    all: matching.length,
    byStage: recordOf(STAGES, count),
  };
}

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
): { id: string; round: ReviewRound; search: string; ids: string[] } | null {
  const lists: [Filters, string][] = [
    [filters, query],
    [{ ...filters, stage: null, unscored: false }, ''],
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
  const ids = selectItems(items, {
    ...filters,
    stage: null,
    unscored: false,
  })
    .map((item) => item.id)
    .filter((one) => one === id || matching.has(one));
  return ids.includes(id) ? ids : [];
}
