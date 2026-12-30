import { ArrowDown, ArrowUp } from 'lucide-react';
import Link from 'next/link';

import {
  count,
  formatAverage,
  formatDay,
  formatDayAndTime,
} from '@/lib/portal/format';
import { roundFor, type StageLabels } from '@/lib/portal/stages';

import { applicantHref, type Sort } from '../_lib/address';
import { isReleased, type ListItem } from '../_lib/list';
import { freezeOrder } from '../_lib/list-order';
import { shownRound, type RoundView } from '../_lib/rounds';
import { SelectAll } from './select-all';
import type { Selection } from './use-selection';

const COLUMNS: { key: string; label: string; sort: Sort | null }[] = [
  { key: 'name', label: 'Applicant', sort: 'name' },
  { key: 'email', label: 'Email', sort: null },
  { key: 'myScore', label: 'Your score', sort: 'myScore' },
  { key: 'average', label: 'Average', sort: 'average' },
  { key: 'stage', label: 'Stage', sort: null },
  { key: 'submitted', label: 'Submitted', sort: 'submitted' },
];

export function ApplicantTable({
  items,
  sort,
  search,
  stageLabels,
  selection,
  onSort,
}: {
  items: ListItem[];
  sort: Sort;
  /** What follows the path in a link that keeps the filters and the search. */
  search: string;
  stageLabels: StageLabels;
  selection: Selection;
  onSort: (sort: Sort) => void;
}) {
  // The roles are spelled out because `display: grid` takes a table's away.
  return (
    <table role="table" className="rv-table" aria-label="Applicants">
      <thead role="rowgroup">
        <tr role="row" className="rv-head">
          <th role="columnheader" scope="col" data-cell="select">
            <SelectAll shown={items} selection={selection} />
          </th>
          {COLUMNS.map((column) => {
            const isSorted = column.sort === sort;
            const Arrow = sort === 'name' ? ArrowUp : ArrowDown;
            return (
              <th
                key={column.key}
                role="columnheader"
                scope="col"
                data-cell={column.key}
                aria-sort={
                  isSorted
                    ? sort === 'name'
                      ? 'ascending'
                      : 'descending'
                    : undefined
                }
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
                  column.label
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {items.map((item) => {
          const round = item.rounds[shownRound(item)];
          return (
            <tr key={item.id} role="row" className="rv-row">
              <td role="cell" data-cell="select">
                <label className="rv-select-box">
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.name}`}
                    checked={selection.isSelected(item.id)}
                    onChange={(event) =>
                      selection.select([item], event.target.checked)
                    }
                  />
                </label>
              </td>
              <td role="cell" data-cell="name">
                <Link
                  href={applicantHref(item.id, roundFor(item.stage), search)}
                  prefetch={false}
                  onNavigate={() =>
                    freezeOrder({
                      search,
                      ids: items.map(({ id }) => id),
                      round: roundFor(item.stage),
                    })
                  }
                  className="rv-row-link font-semibold wrap-anywhere"
                >
                  {item.name}
                </Link>
                {item.facts ? (
                  <span className="rv-small ap-muted line-clamp-1 wrap-anywhere">
                    {item.facts}
                  </span>
                ) : null}
              </td>
              <td
                role="cell"
                data-cell="email"
                className="rv-small ap-muted truncate"
              >
                {item.email}
              </td>
              <td role="cell" data-cell="myScore">
                <span className="rv-row-label">Your score</span>
                {round.myScore === null ? (
                  <None label="Not scored" />
                ) : (
                  <span className="font-semibold tabular-nums">
                    {round.myScore}
                  </span>
                )}
              </td>
              <td role="cell" data-cell="average">
                <span className="rv-row-label">Average</span>
                <Average round={round} />
              </td>
              <td role="cell" data-cell="stage">
                {stageLabels[item.stage]}
                {isReleased(item) ? null : (
                  <span className="rv-small ap-muted block">Not released</span>
                )}
              </td>
              <td
                role="cell"
                data-cell="submitted"
                className="ap-muted tabular-nums"
              >
                <span className="lg:hidden">{formatDay(item.submittedAt)}</span>
                <span className="max-lg:hidden">
                  {formatDayAndTime(item.submittedAt)}
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function None({ label }: { label: string }) {
  return (
    <span className="ap-muted">
      <span aria-hidden>–</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function Average({ round: { scores, average } }: { round: RoundView }) {
  if (scores === 0) return <None label="No scores" />;
  // Others have scored and this officer has not.
  if (average === null) {
    return <span className="ap-muted">{count(scores, 'score')}</span>;
  }
  return (
    <span className="tabular-nums">
      {formatAverage(average)}{' '}
      <span className="ap-muted">
        <span aria-hidden>({scores})</span>
        <span className="sr-only">from {count(scores, 'score')}</span>
      </span>
    </span>
  );
}
