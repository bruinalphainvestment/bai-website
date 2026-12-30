'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  REVIEW_ROUNDS,
  STAGES,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

import {
  formatAverage,
  formatDay,
  formatDayAndTime,
  formatTime,
} from '../_lib/format';
import {
  countStages,
  filtersToSearch,
  isReleased,
  parseFilters,
  ROUND_LABELS,
  selectItems,
  SORTS,
  type Filters,
  type ListItem,
  type RoundView,
  type Sort,
} from '../_lib/list';
import { freezeOrder } from '../_lib/list-order';
import { getStoredScores, hasUnsaved } from '../_lib/review-store';
import { useUnsaved } from './use-unsaved';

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
  const router = useRouter();
  const urlFilters = parseFilters(new URLSearchParams(useSearchParams()));
  const [query, setQuery] = useQuery(urlFilters);
  const filters: Filters = { ...urlFilters, query };

  // Back can show a copy of this page from before a score was saved.
  const isUnsaved = useUnsaved();
  const askedFor = useRef('');
  useEffect(() => {
    // Asked again, because a draft may have been picked up since the render.
    if (isUnsaved || hasUnsaved()) return;
    const missed = getStoredScores()
      .filter(({ target, score }) => {
        const item = items.find(({ id }) => id === target.applicationId);
        return item && item.rounds[target.round].myScore !== score;
      })
      .map(({ savedAt }) => savedAt)
      .join();
    // Once for each save: the list can also be newer than what this tab knows.
    if (!missed || missed === askedFor.current) return;
    askedFor.current = missed;
    router.refresh();
  }, [isUnsaved, items, router]);

  const search = filtersToSearch(filters);
  const { shown, counts } = useMemo(() => {
    const current = parseFilters(new URLSearchParams(search));
    return {
      shown: selectItems(items, current),
      counts: countStages(items, current),
    };
  }, [items, search]);

  const change = (patch: Partial<Filters>) => {
    const next = filtersToSearch({ ...filters, ...patch });
    window.history.replaceState(null, '', `/review${next}`);
  };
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
            href={`/review${filtersToSearch({ ...filters, stage })}`}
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
              ? `${items.length} ${items.length === 1 ? 'applicant' : 'applicants'}`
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
            href={`/review${filtersToSearch({ ...filters, showAverages: !filters.showAverages })}`}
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
                setQuery('');
                change({ query: '', stage: null, todo: null });
              }}
            >
              Show all applicants
            </button>
          ) : null}
        </div>
      ) : (
        <Table
          items={shown}
          sort={filters.sort}
          search={search}
          stageLabels={stageLabels}
          onSort={(sort) => change({ sort })}
        />
      )}
    </>
  );
}

/** What is typed, written to the URL after a pause. */
function useQuery(urlFilters: Filters): [string, (query: string) => void] {
  const urlQuery = urlFilters.query;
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
      const filters = parseFilters(new URLSearchParams(window.location.search));
      window.history.replaceState(
        null,
        '',
        `/review${filtersToSearch({ ...filters, query })}`,
      );
    }, QUERY_DELAY_MS);
  };
  return [state.query, setQuery];
}

const COLUMNS: { key: string; label: string; sort: Sort | null }[] = [
  { key: 'name', label: 'Name', sort: 'name' },
  { key: 'submitted', label: 'Submitted', sort: 'submitted' },
  ...REVIEW_ROUNDS.map((round) => ({
    key: round,
    label: ROUND_LABELS[round],
    sort: round,
  })),
  { key: 'stage', label: 'Stage', sort: null },
];

function Table({
  items,
  sort,
  search,
  stageLabels,
  onSort,
}: {
  items: ListItem[];
  sort: Sort;
  search: string;
  stageLabels: Record<Stage, string>;
  onSort: (sort: Sort) => void;
}) {
  // The roles are spelled out because `display: grid` takes a table's away.
  return (
    <table role="table" className="rv-table" aria-label="Applicants">
      <thead role="rowgroup">
        <tr role="row" className="rv-head">
          {COLUMNS.map((column) => {
            const isSorted = column.sort === sort;
            const Arrow = sort === 'name' ? ArrowUp : ArrowDown;
            return (
              <th
                key={column.key}
                role="columnheader"
                scope="col"
                aria-sort={
                  isSorted
                    ? sort === 'name'
                      ? 'ascending'
                      : 'descending'
                    : undefined
                }
                className="text-left"
              >
                {column.sort ? (
                  <button
                    type="button"
                    className="rv-sort"
                    onClick={() => column.sort && onSort(column.sort)}
                  >
                    {column.label}
                    {isSorted ? <Arrow size={14} aria-hidden /> : null}
                  </button>
                ) : (
                  <span className="rv-small font-semibold">{column.label}</span>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {items.map((item) => (
          <tr key={item.id} role="row" className="rv-row">
            <td role="cell" data-cell="name">
              <Link
                href={`/review/${item.id}${search}`}
                prefetch={false}
                onNavigate={() =>
                  freezeOrder({ search, ids: items.map(({ id }) => id) })
                }
                className="rv-row-link block font-semibold wrap-anywhere"
              >
                {item.name}
              </Link>
              <span className="rv-small ap-muted block wrap-anywhere">
                {item.email}
              </span>
              <span className="rv-small ap-muted block lg:hidden">
                {formatDayAndTime(item.submittedAt)}
              </span>
            </td>
            <td role="cell" data-cell="submitted" className="tabular-nums">
              {formatDay(item.submittedAt)}
              <span className="rv-small ap-muted block">
                {formatTime(item.submittedAt)}
              </span>
            </td>
            {REVIEW_ROUNDS.map((round) => (
              <td
                key={round}
                role="cell"
                data-cell={round}
                data-empty={item.rounds[round].scores === 0}
              >
                <span className="rv-row-label">{ROUND_LABELS[round]}</span>
                <RoundCell round={item.rounds[round]} />
              </td>
            ))}
            <td role="cell" data-cell="stage">
              <span className="font-semibold">{stageLabels[item.stage]}</span>
              {isReleased(item) ? (
                // Everyone starts out seeing "Applied", so that needs no note.
                item.stage === 'applied' ? null : (
                  <span className="rv-small ap-muted block">Released</span>
                )
              ) : (
                <span className="rv-small block">
                  <span className="rv-pending">Not released</span>
                  {item.releasedStage ? (
                    <span className="ap-muted lg:block">
                      <span className="lg:hidden">. </span>
                      Sees {stageLabels[item.releasedStage]}
                    </span>
                  ) : null}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RoundCell({ round }: { round: RoundView }) {
  const { scores, average, myScore, isHidden } = round;
  if (scores === 0) {
    return (
      <span className="ap-muted">
        <span aria-hidden>–</span>
        <span className="sr-only">No scores</span>
      </span>
    );
  }
  return (
    <>
      <span className="block tabular-nums">
        <span className={isHidden ? 'ap-muted' : 'font-semibold'}>
          {average === null ? 'Hidden' : formatAverage(average)}
        </span>{' '}
        <span className="rv-small ap-muted">
          <span aria-hidden>({scores})</span>
          <span className="sr-only">
            from {scores === 1 ? '1 score' : `${scores} scores`}
          </span>
        </span>
      </span>
      {myScore === null ? null : (
        <span className="rv-small ap-muted block tabular-nums">
          You: {myScore}
        </span>
      )}
    </>
  );
}
