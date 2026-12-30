import { formatDayAndTime } from '@/lib/portal/format';
import type { Stage } from '@/lib/portal/types';

import type { HistoryEntry } from '../../_lib/history';
import { ROUND_LABELS } from '../../_lib/list';

function describe(entry: HistoryEntry, labels: Record<Stage, string>): string {
  switch (entry.type) {
    case 'submit':
      return 'Application submitted';
    case 'resubmit':
      return 'Application resubmitted';
    case 'review':
      return `${ROUND_LABELS[entry.round]} review saved by ${entry.actor}`;
    case 'stage':
      return `Stage changed ${entry.from ? `from ${labels[entry.from]} ` : ''}to ${labels[entry.to]} by ${entry.actor}`;
    case 'release':
      return `${labels[entry.to]} released by ${entry.actor}`;
    case 'emailRetry':
      return `Email resend requested by ${entry.actor}`;
  }
}

export function History({
  entries,
  labels,
}: {
  entries: HistoryEntry[];
  labels: Record<Stage, string>;
}) {
  return (
    <section aria-labelledby="history-heading" className="mt-4">
      <h3 id="history-heading" className="rv-small ap-muted">
        History
      </h3>
      <ul className="mt-1 space-y-2">
        {entries.map((entry) => (
          <li key={entry.id}>
            <span className="wrap-anywhere">{describe(entry, labels)}</span>
            <time
              dateTime={entry.at}
              className="rv-small ap-muted block tabular-nums"
            >
              {formatDayAndTime(entry.at)}
            </time>
          </li>
        ))}
      </ul>
    </section>
  );
}
