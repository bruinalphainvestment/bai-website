'use client';

import { pacificMoment } from '@/lib/portal/format';

import { ArrowIcon } from '../../_components/icons';
import { Link } from '../../_components/link';
import type { FormCycle } from '../_lib/protocol';

export function DoneStep({
  cycle,
  submittedAt,
  onEdit,
}: {
  cycle: FormCycle;
  submittedAt: string;
  onEdit: () => void;
}) {
  const { confirmation } = cycle;
  return (
    <div>
      <h1 id="step-heading" tabIndex={-1} className="ap-display ap-title">
        {confirmation.heading}
      </h1>
      <p className="ap-lead ap-prose mt-5 max-w-[52ch]">{confirmation.body}</p>
      <p className="ap-muted mt-5">
        Submitted {pacificMoment(submittedAt)}.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3">
        <Link href="/status" className="ap-button max-[26rem]:w-full">
          View application status
          <ArrowIcon />
        </Link>
        <button type="button" className="ap-text-button" onClick={onEdit}>
          Edit application
        </button>
      </div>
    </div>
  );
}
