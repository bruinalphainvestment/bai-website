'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { count } from '@/lib/portal/format';
import {
  REVIEW_ROUNDS,
  STAGES,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

import {
  countStages,
  filtersToSearch,
  parseFilters,
  queryToHash,
  ROUND_LABELS,
  selectItems,
  SORTS,
  type Filters,
  type ListItem,
  type Sort,
} from '../_lib/list';
import { getStoredScores } from '../_lib/review-store';
import { replaceAddress, useSearchText } from '../_lib/search-text';
import { ApplicantTable } from './applicant-table';
import { useRefreshFor } from './use-refresh-for';

const SORT_LABELS: Record<Sort, string> = {
  submitted: 'Newest first',
  name: 'Name',
  application: 'Application score',
  coffeeChat: 'Coffee chat score',
  finalRound: 'Interview score',
};
const QUERY_DELAY_MS = 200;

type Props = {
  items: ListItem[];
  stageLabels: Record<Stage, string>;
  isAdmin: boolean;
};

/**
 * Every applicant is already here, so filtering is instant. The filters live
 * in the URL: Back, a reload and a shared link all show the same list.
 */
export function ApplicantList({ items, stageLabels, isAdmin }: Props) {
  const filters = parseFilters(new URLSearchParams(useSearchParams()));
  const [query, setQuery] = useQuery();

  const findMissedScores = useCallback(
    () =>
      getStoredScores()
        .filter(({ target, score }) => {
          const item = items.find(({ id }) => id === target.applicationId);
          return item && item.rounds[target.round].myScore !== score;
        })
        .map(({ savedAt }) => savedAt)
        .join(),
    [items],
  );
  useRefreshFor(findMissedScores);

  const search = filtersToSearch(filters);
  const { shown, counts } = useMemo(() => {
    const current = parseFilters(new URLSearchParams(search));
    return {
      shown: selectItems(items, current, query),
      counts: countStages(items, current, query),
    };
  }, [items, search, query]);

  /** What follows the path in a link that keeps the filters and the search. */
  const linkWith = (patch: Partial<Filters>) =>
    filtersToSearch({ ...filters, ...patch }) + queryToHash(query);
  const change = (patch: Partial<Filters>) =>
    replaceAddress(`/review${linkWith(patch)}`);
  const isFiltered = Boolean(query.trim() || filters.stage || filters.todo);
  const hasHidden = items.some((item) =>
    REVIEW_ROUNDS.some((round) => item.rounds[round].isHidden),
  );

  return (
    <>
      <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-[minmax(16rem,24rem)_14rem]">
        <div className="order-first max-md:col-span-2">
          <label htmlFor="applicant-search" className="rv-label">
            Search by name or email
          </label>
          <input
            id="applicant-search"
            type="search"
            className="rv-input"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="applicant-todo" className="rv-label">
            Left for me to score
          </label>
          <select
            id="applicant-todo"
            className="rv-input rv-select"
            value={filters.todo ?? ''}
            onChange={(event) =>
              change({
                todo: (event.target.value || null) as ReviewRound | null,
              })
            }
          >
            <option value="">Everyone</option>
            {REVIEW_ROUNDS.map((round) => (
              <option key={round} value={round}>
                {ROUND_LABELS[round]}
              </option>
            ))}
          </select>
        </div>
        <div className="order-first md:hidden">
          <label htmlFor="applicant-stage" className="rv-label">
            Stage
          </label>
          <select
            id="applicant-stage"
            className="rv-input rv-select"
            value={filters.stage ?? ''}
            onChange={(event) =>
              change({ stage: (event.target.value || null) as Stage | null })
            }
          >
            <option value="">All stages ({counts.all})</option>
            {STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {stageLabels[stage]} ({counts.byStage[stage]})
              </option>
            ))}
          </select>
        </div>
      </div>

      <nav aria-label="Stage" className="rv-stages mt-4 max-md:hidden">
        {[null, ...STAGES].map((stage) => (
          <Link
            key={stage ?? 'all'}
            href={`/review${linkWith({ stage })}`}
            aria-current={filters.stage === stage ? 'true' : undefined}
            onNavigate={(event) => {
              event.preventDefault();
              change({ stage });
            }}
          >
            {stage ? stageLabels[stage] : 'All'}
            <span>{stage ? counts.byStage[stage] : counts.all}</span>
          </Link>
        ))}
      </nav>

      <div className="rv-small ap-muted mt-4 mb-2 flex flex-wrap items-center gap-x-4 lg:px-3">
        <div className="flex items-center justify-between gap-4 max-lg:w-full">
          <p role="status">
            {shown.length === items.length
              ? count(items.length, 'applicant')
              : `${shown.length} of ${items.length} applicants`}
          </p>
          {/* A wide screen sorts from the column headings. */}
          <label className="flex items-center gap-2 lg:hidden">
            Sort
            <select
              className="rv-input rv-select"
              value={filters.sort}
              onChange={(event) => change({ sort: event.target.value as Sort })}
            >
              {SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {SORT_LABELS[sort]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {hasHidden ? <p>You see an average once you have scored too.</p> : null}
        {isAdmin && (hasHidden || filters.showAverages) ? (
          <Link
            href={`/review${linkWith({ showAverages: !filters.showAverages })}`}
            replace
            scroll={false}
            className="rv-link"
          >
            {filters.showAverages
              ? 'Hide averages I haven’t scored'
              : 'Show every average'}
          </Link>
        ) : null}
      </div>

      {shown.length === 0 ? (
        <div className="border-t border-(--ap-hairline) py-12">
          <p>
            {filters.todo && !query.trim() && !filters.stage
              ? `You have scored everyone for the ${ROUND_LABELS[filters.todo].toLowerCase()} round.`
              : 'No applicants match.'}
          </p>
          {isFiltered ? (
            <button
              type="button"
              className="rv-link"
              onClick={() => {
                change({ stage: null, todo: null });
                setQuery('');
              }}
            >
              Show all applicants
            </button>
          ) : null}
        </div>
      ) : (
        <ApplicantTable
          items={shown}
          sort={filters.sort}
          search={linkWith({})}
          stageLabels={stageLabels}
          onSort={(sort) => change({ sort })}
        />
      )}
    </>
  );
}

/** What is typed, written to the URL after a pause. */
function useQuery(): [string, (query: string) => void] {
  const urlQuery = useSearchText();
  const [state, setState] = useState({
    query: urlQuery,
    written: urlQuery,
    seen: urlQuery,
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The URL changed and it wasn't this box: Back, or a link to this page.
  if (urlQuery !== state.seen) {
    const isOurs = urlQuery === state.written || state.query !== state.written;
    setState({
      ...state,
      seen: urlQuery,
      ...(isOurs ? {} : { query: urlQuery, written: urlQuery }),
    });
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  const setQuery = (query: string) => {
    setState((current) => ({ ...current, query }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const written = query.trim();
      setState((current) => ({ ...current, written }));
      replaceAddress(`/review${window.location.search}${queryToHash(query)}`);
    }, QUERY_DELAY_MS);
  };
  return [state.query, setQuery];
}
