'use client';

import { pacificMoment } from '../../_components/format';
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
      <svg
        aria-hidden="true"
        viewBox="0 0 240 72"
        fill="none"
        className="mb-8 h-14 w-48"
      >
        <path
          className="ap-draw"
          pathLength="1"
          d="M4 64 L84 40 L112 52 L232 8"
          stroke="var(--color-gold-start)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </svg>
      <h1 id="step-heading" tabIndex={-1} className="ap-display ap-title">
        {confirmation.heading}
      </h1>
      <p className="ap-lead ap-prose mt-5 max-w-[52ch]">{confirmation.body}</p>
      <p className="ap-muted mt-5">
        Submitted {pacificMoment(submittedAt)}
      </p>
      <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3">
        <Link href="/status" className="ap-button max-[26rem]:w-full">
          See your status
          <ArrowIcon />
        </Link>
        <button type="button" className="ap-text-button" onClick={onEdit}>
          Edit your application
        </button>
      </div>
    </div>
  );
}
