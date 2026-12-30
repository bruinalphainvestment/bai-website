import { ROUND_LABELS } from '@/lib/portal/stages';
import { REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import { useAttention } from '../../_components/use-unsaved';
import type { ReviewTarget } from '../../_lib/review-store';

/** Which round the panel shows. A round that needs this officer says so. */
export function RoundSwitch({
  target: { userId, applicationId, round },
  onChange,
}: {
  target: ReviewTarget;
  onChange: (round: ReviewRound) => void;
}) {
  const attention = useAttention(userId);
  return (
    <div role="group" aria-label="Round" className="rv-rounds mt-1">
      {REVIEW_ROUNDS.map((one) => {
        const kind = attention.find(
          ({ target }) =>
            target.applicationId === applicationId && target.round === one,
        )?.kind;
        return (
          <button
            key={one}
            type="button"
            aria-pressed={one === round}
            data-attention={kind}
            onClick={() => onChange(one)}
          >
            {ROUND_LABELS[one]}
            {kind ? (
              <span className="sr-only">
                {kind === 'unsaved' ? ', not saved' : ', needs attention'}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
