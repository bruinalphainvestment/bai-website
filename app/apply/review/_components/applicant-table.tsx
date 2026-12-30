import { ArrowDown, ArrowUp } from 'lucide-react';
import Link from 'next/link';

import {
  count,
  formatAverage,
  formatDay,
  formatDayAndTime,
  formatTime,
} from '@/lib/portal/format';
import { REVIEW_ROUNDS, type Stage } from '@/lib/portal/types';

import {
  isReleased,
  ROUND_LABELS,
  type ListItem,
  type RoundView,
  type Sort,
} from '../_lib/list';
import { freezeOrder } from '../_lib/list-order';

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

export function ApplicantTable({
  items,
  sort,
  search,
  stageLabels,
  onSort,
}: {
  items: ListItem[];
  sort: Sort;
  /** What follows the path in a link that keeps the filters and the search. */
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
          <span className="sr-only">from {count(scores, 'score')}</span>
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
