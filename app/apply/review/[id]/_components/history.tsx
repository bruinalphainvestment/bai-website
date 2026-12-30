import { formatDayAndTime } from '@/lib/portal/format';
import { ROUND_LABELS, type StageLabels } from '@/lib/portal/stages';

import type { HistoryEntry } from '../../_lib/history';

function describe(entry: HistoryEntry, labels: StageLabels): string {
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
  labels: StageLabels;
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
