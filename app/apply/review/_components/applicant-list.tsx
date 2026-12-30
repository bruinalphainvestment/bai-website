'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useRef } from 'react';

import { count } from '@/lib/portal/format';
import type { StageLabels } from '@/lib/portal/stages';

import {
  EVERYONE,
  filtersToSearch,
  parseFilters,
  queryToHash,
  SORTS,
  type Filters,
  type Sort,
} from '../_lib/address';
import {
  countStages,
  nextUnscored,
  selectItems,
  type ListItem,
} from '../_lib/list';
import { getStoredScores } from '../_lib/review-store';
import { progressOf, shownRound } from '../_lib/rounds';
import { replaceAddress } from '../_lib/search-text';
import { ApplicantTable } from './applicant-table';
import { ListHeader } from './list-header';
import { ListToolbar } from './list-toolbar';
import { MoveBar } from './move-bar';
import { SelectAll } from './select-all';
import { useQuery } from './use-query';
import { useRefreshFor } from './use-refresh-for';
import { useSelection } from './use-selection';

const SORT_LABELS: Record<Sort, string> = {
  submitted: 'Newest first',
  name: 'Name',
  myScore: 'Your score',
  average: 'Average',
};

/**
 * Every applicant is already here, so filtering is instant. The filters live
 * in the URL: Back, a reload and a shared link all show the same list.
 */
export function ApplicantList({
  title,
  items,
  stageLabels,
  userId,
  isAdmin,
  isOwnHidden,
  actions,
  notices,
}: {
  title: string;
  items: ListItem[];
  stageLabels: StageLabels;
  userId: string;
  isAdmin: boolean;
  /** The officer applied too, and their application is not among `items`. */
  isOwnHidden: boolean;
  /** Beside the title, before the button that starts reviewing. */
  actions: React.ReactNode;
  notices: React.ReactNode;
}) {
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
  const { all, shown, counts, next } = useMemo(() => {
    const current = parseFilters(new URLSearchParams(search));
    return {
      all: selectItems(items, { ...current, ...EVERYONE }),
      shown: selectItems(items, current, query),
      counts: countStages(items, current, query),
      next: nextUnscored(items, current, query),
    };
  }, [items, search, query]);
  const selection = useSelection(all);
  const headingRef = useRef<HTMLHeadingElement>(null);

  /** What follows the path in a link that keeps the filters and the search. */
  const linkWith = (patch: Partial<Filters>) =>
    filtersToSearch({ ...filters, ...patch }) + queryToHash(query);
  const change = (patch: Partial<Filters>) =>
    replaceAddress(`/review${linkWith(patch)}`);
  const hasHidden = items.some(
    (item) => item.rounds[shownRound(item)].isHidden,
  );

  return (
    <>
      <ListHeader
        headingRef={headingRef}
        title={title}
        progress={progressOf(items)}
        next={next}
        actions={actions}
      />
      {notices}

      <ListToolbar
        filters={filters}
        query={query}
        counts={counts}
        stageLabels={stageLabels}
        linkWith={linkWith}
        onChange={change}
        onQuery={setQuery}
      />

      <div className="rv-list-meta rv-small ap-muted">
        <div className="flex items-center max-lg:w-full">
          {/* A wide screen has this box, and the order, in the column headings. */}
          <SelectAll
            shown={shown}
            selection={selection}
            className="-ml-1 lg:hidden"
          />
          <p role="status">
            {shown.length === items.length
              ? count(items.length, 'applicant')
              : `${shown.length} of ${items.length} applicants`}
          </p>
          <label className="ml-auto lg:hidden">
            <span className="sr-only">Sort</span>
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
        {isOwnHidden ? <p>Your own application is hidden.</p> : null}
        {hasHidden ? <p>Averages appear after you score.</p> : null}
        {isAdmin && (hasHidden || filters.showAverages) ? (
          <Link
            href={`/review${linkWith({ showAverages: !filters.showAverages })}`}
            replace
            scroll={false}
            className="rv-link"
          >
            {filters.showAverages ? 'Hide averages' : 'Show all averages'}
          </Link>
        ) : null}
      </div>

      {shown.length === 0 ? (
        <div className="border-t border-(--ap-hairline) py-10">
          <p>
            {filters.unscored && !query.trim() && !filters.stage
              ? 'No applicants left to score.'
              : 'No applicants match.'}
          </p>
          <button
            type="button"
            className="rv-link"
            onClick={() => {
              change(EVERYONE);
              setQuery('');
            }}
          >
            Show all applicants
          </button>
        </div>
      ) : (
        <ApplicantTable
          items={shown}
          sort={filters.sort}
          search={linkWith({})}
          stageLabels={stageLabels}
          selection={selection}
          onSort={(sort) => change({ sort })}
        />
      )}

      <MoveBar
        selection={selection}
        shown={shown}
        stageLabels={stageLabels}
        userId={userId}
        onClose={() => headingRef.current?.focus({ preventScroll: true })}
      />
    </>
  );
}
