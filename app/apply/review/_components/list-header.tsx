import Link from 'next/link';

import { applicantHref } from '../_lib/address';
import type { StartingPoint } from '../_lib/list';
import { freezeOrder } from '../_lib/list-order';

/** Where this officer stands, and the button that takes them to the next one. */
export function ListHeader({
  headingRef,
  title,
  progress: { scored, total },
  next,
  actions,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
  title: string;
  progress: { scored: number; total: number };
  next: StartingPoint | null;
  actions: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div>
        <h1 ref={headingRef} tabIndex={-1} className="ap-display rv-title">
          {title} applicants
        </h1>
        {total > 0 ? (
          <div className="mt-2 flex items-center gap-3">
            <p className="tabular-nums">
              {scored === total
                ? 'Scoring complete'
                : `${scored} of ${total} scored`}
            </p>
            {scored < total ? (
              <div className="rv-progress" aria-hidden>
                <div style={{ width: `${(scored / total) * 100}%` }} />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {actions}
        {next ? (
          <Link
            href={applicantHref(next.id, next.round, next.search)}
            prefetch={false}
            onNavigate={() => freezeOrder(next)}
            className="rv-button rv-button-primary max-md:order-first"
          >
            {scored === 0 ? 'Start reviewing' : 'Continue reviewing'}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
