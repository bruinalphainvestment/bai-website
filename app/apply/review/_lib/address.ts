/**
 * The addresses of the officers' pages: which applicants the list shows, and
 * where the next one is. An applicant's page carries the list's address along,
 * so that it leads back to the same list. Pure, for the browser and the server.
 */
import {
  REVIEW_ROUNDS,
  STAGES,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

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

/** Over other filters: every applicant, in the same order. */
export const EVERYONE = { stage: null, unscored: false } as const;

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
 * To an applicant, to score a round. The address names the round: someone who was
 * moved a moment ago must not get this score for another one. No round for a
 * decided applicant. `search` is the list's filters and search text.
 */
export function applicantHref(
  id: string,
  round: ReviewRound | null,
  search: string,
): string {
  if (!round) return `/review/${id}${search}`;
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
