/**
 * The applicant list: its filters, their place in the URL, and the order. Pure,
 * and used by the list in the browser and by "previous" and "next" on the
 * server, so both always agree.
 */
import type { ApplicationListItem } from '@/lib/portal/data/review';
import {
  REVIEW_ROUNDS,
  STAGES,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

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
  rounds: Record<ReviewRound, RoundView>;
};

export function isReleased(item: Pick<ListItem, 'stage' | 'releasedStage'>) {
  return item.stage === item.releasedStage;
}

export const SORTS = ['submitted', 'name', ...REVIEW_ROUNDS] as const;
export type Sort = (typeof SORTS)[number];

export type Filters = {
  /** Part of a name or email. */
  query: string;
  stage: Stage | null;
  /** Only applicants this officer hasn't scored in this round. */
  todo: ReviewRound | null;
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
  return {
    query: (params.get('q') ?? '').slice(0, 200),
    stage: oneOf(STAGES, params.get('stage')),
    todo: oneOf(REVIEW_ROUNDS, params.get('todo')),
    sort: oneOf(SORTS, params.get('sort')) ?? 'submitted',
    showAverages: params.get('averages') === 'shown',
  };
}

/** `?stage=applied`, or an empty string when nothing is filtered. */
export function filtersToSearch(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set('q', filters.query.trim());
  if (filters.stage) params.set('stage', filters.stage);
  if (filters.todo) params.set('todo', filters.todo);
  if (filters.sort !== 'submitted') params.set('sort', filters.sort);
  if (filters.showAverages) params.set('averages', 'shown');
  const search = params.toString();
  return search && `?${search}`;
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

function matches(item: ListItem, filters: Omit<Filters, 'stage'>): boolean {
  const query = filters.query.trim().toLowerCase();
  if (
    query &&
    !item.name.toLowerCase().includes(query) &&
    !item.email.toLowerCase().includes(query)
  ) {
    return false;
  }
  return !filters.todo || item.rounds[filters.todo].myScore === null;
}

function compare(a: ListItem, b: ListItem, sort: Sort): number {
  switch (sort) {
    case 'submitted':
      return b.submittedAt.localeCompare(a.submittedAt);
    case 'name':
      return a.name.localeCompare(b.name);
    default:
      // Highest first. No average, or a hidden one, goes last.
      return (b.rounds[sort].average ?? 0) - (a.rounds[sort].average ?? 0);
  }
}

export function selectItems(items: ListItem[], filters: Filters): ListItem[] {
  return items
    .filter(
      (item) =>
        matches(item, filters) &&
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
): { all: number; byStage: Record<Stage, number> } {
  const matching = items.filter((item) => matches(item, filters));
  const count = (stage: Stage) =>
    matching.filter((item) => item.stage === stage).length;
  return {
    all: matching.length,
    byStage: Object.fromEntries(
      STAGES.map((stage) => [stage, count(stage)]),
    ) as Record<Stage, number>,
  };
}

export type Position = {
  previous: string | null;
  next: string | null;
  /** From 1, in the filtered list. */
  index: number;
  total: number;
};

/**
 * Where one applicant is in the filtered list. They keep their place even when
 * they stop matching, which is what scoring does under "not scored by me".
 */
export function findPosition(
  items: ListItem[],
  filters: Filters,
  id: string,
): Position | null {
  const matching = new Set(selectItems(items, filters).map((item) => item.id));
  const ordered = selectItems(items, {
    ...filters,
    query: '',
    stage: null,
    todo: null,
  }).filter((item) => item.id === id || matching.has(item.id));
  const index = ordered.findIndex((item) => item.id === id);
  if (index === -1) return null;
  return {
    previous: ordered[index - 1]?.id ?? null,
    next: ordered[index + 1]?.id ?? null,
    index: index + 1,
    total: ordered.length,
  };
}
