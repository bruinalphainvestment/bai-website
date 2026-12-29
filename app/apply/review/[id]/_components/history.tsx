import type { Stage } from '@/lib/portal/types';

import { formatDayAndTime } from '../../_lib/format';
import type { HistoryEntry } from '../../_lib/history';
import { ROUND_LABELS } from '../../_lib/list';

function describe(entry: HistoryEntry, labels: Record<Stage, string>): string {
  switch (entry.type) {
    case 'submit':
      return 'The applicant submitted';
    case 'resubmit':
      return 'The applicant submitted again';
    case 'review':
      return `${entry.actor} reviewed the ${ROUND_LABELS[entry.round].toLowerCase()} round`;
    case 'stage':
      return `${entry.actor} moved them ${entry.from ? `from ${labels[entry.from]} ` : ''}to ${labels[entry.to]}`;
    case 'release':
      return `${entry.actor} released ${labels[entry.to]}`;
    case 'emailRetry':
      return `${entry.actor} sent an email again`;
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
    <section aria-labelledby="history-heading" className="rv-section">
      <details>
        <summary className="flex min-h-[var(--rv-control)] cursor-pointer items-center justify-between gap-4">
          <h2 id="history-heading" className="ap-display rv-heading">
            History
          </h2>
          <span className="rv-small ap-muted">
            {entries.length === 1 ? '1 entry' : `${entries.length} entries`}
          </span>
        </summary>
        <ul className="mt-2 space-y-2">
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
      </details>
    </section>
  );
}
