'use client';

import { CheckIcon } from '../../_components/icons';
import type { DraftState } from '../_lib/draft-store';
import { saveLabel } from '../_lib/save-label';

export function SaveStatus({
  state,
  onRetry,
}: {
  state: DraftState;
  onRetry?: () => void;
}) {
  const { text, tone } = saveLabel(state);
  return (
    <span className="ap-save flex items-center gap-1.5" data-tone={tone}>
      {tone === 'done' ? (
        <CheckIcon className="text-[var(--ap-gold-ink)]" />
      ) : null}
      {text}
      {onRetry && state.saving === 'retrying' ? (
        <button type="button" className="ap-text-button ml-2" onClick={onRetry}>
          Retry now
        </button>
      ) : null}
    </span>
  );
}

/** Reads out trouble and its end, but not every save. */
export function SaveAnnouncer({ state }: { state: DraftState }) {
  const { text, tone } = saveLabel(state);
  return (
    <p role="status" className="sr-only">
      {tone === 'bad' ? `Your answers: ${text}` : ''}
    </p>
  );
}
