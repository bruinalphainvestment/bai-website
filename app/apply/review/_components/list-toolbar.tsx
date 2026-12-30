import Link from 'next/link';
import { useRef } from 'react';

import type { StageLabels } from '@/lib/portal/stages';
import { STAGES, type Stage } from '@/lib/portal/types';

import type { Filters } from '../_lib/address';
import type { StageCounts } from '../_lib/list';
import { useShortcuts } from './use-shortcuts';

/** Search, stage and "not scored by you", in one row where they fit. */
export function ListToolbar({
  filters,
  query,
  counts,
  stageLabels,
  linkWith,
  onChange,
  onQuery,
}: {
  filters: Filters;
  query: string;
  counts: StageCounts;
  stageLabels: StageLabels;
  linkWith: (patch: Partial<Filters>) => string;
  onChange: (patch: Partial<Filters>) => void;
  onQuery: (query: string) => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  useShortcuts({
    '/': () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    },
  });

  return (
    <div className="rv-toolbar">
      <div className="rv-search">
        <input
          ref={searchRef}
          type="search"
          className="rv-input"
          aria-label="Search by name or email"
          aria-keyshortcuts="/"
          placeholder="Search by name or email"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
        <kbd aria-hidden>/</kbd>
      </div>

      <nav aria-label="Stage" className="rv-stages max-xl:hidden">
        {[null, ...STAGES].map((stage) => (
          <Link
            key={stage ?? 'all'}
            href={`/review${linkWith({ stage })}`}
            aria-current={filters.stage === stage ? 'true' : undefined}
            onNavigate={(event) => {
              event.preventDefault();
              onChange({ stage });
            }}
          >
            {stage ? stageLabels[stage] : 'All'}
            <span>{stage ? counts.byStage[stage] : counts.all}</span>
          </Link>
        ))}
      </nav>
      <select
        aria-label="Stage"
        className="rv-input rv-select xl:hidden"
        value={filters.stage ?? ''}
        onChange={(event) =>
          onChange({ stage: (event.target.value || null) as Stage | null })
        }
      >
        <option value="">All stages ({counts.all})</option>
        {STAGES.map((stage) => (
          <option key={stage} value={stage}>
            {stageLabels[stage]} ({counts.byStage[stage]})
          </option>
        ))}
      </select>

      <label className="rv-toggle">
        <input
          type="checkbox"
          checked={filters.unscored}
          onChange={(event) => onChange({ unscored: event.target.checked })}
        />
        Not scored by you
      </label>
    </div>
  );
}
