'use client';

import { CheckIcon } from '../../_components/icons';
import { hasUnsavedAnswers, type DraftState } from '../_lib/draft-store';

type Label = { text: string; tone: 'calm' | 'done' | 'bad' };

function labelFor(state: DraftState): Label {
  const isDirty = hasUnsavedAnswers(state);
  // Saving can stop, such as at the deadline, with everything already saved.
  if (state.clashes || (isDirty && (state.block || state.formChanged))) {
    return { text: 'Not saved', tone: 'bad' };
  }
  if (Object.keys(state.serverErrors).length > 0) {
    return { text: 'Not all saved', tone: 'bad' };
  }
  if (state.saving === 'retrying') {
    return isDirty
      ? { text: 'Not saved, trying again', tone: 'bad' }
      : { text: 'Can’t connect, trying again', tone: 'bad' };
  }
  if (Object.values(state.uploads).some(({ progress }) => progress !== null)) {
    return { text: 'Uploading', tone: 'calm' };
  }
  switch (state.saving) {
    case 'checking':
      return { text: 'Checking', tone: 'calm' };
    case 'waiting':
    case 'sending':
      return { text: 'Saving', tone: 'calm' };
    case 'idle':
      return { text: 'Saved', tone: 'done' };
  }
}

/** Always says what is true right now: "Saved" only once the server has it all. */
export function SaveStatus({
  state,
  onRetry,
}: {
  state: DraftState;
  onRetry?: () => void;
}) {
  const { text, tone } = labelFor(state);
  return (
    <span className="ap-save flex items-center gap-1.5" data-tone={tone}>
      {tone === 'done' ? (
        <CheckIcon className="text-[var(--ap-gold-ink)]" />
      ) : null}
      {text}
      {onRetry && state.saving === 'retrying' ? (
        <button type="button" className="ap-text-button ml-2" onClick={onRetry}>
          Try now
        </button>
      ) : null}
    </span>
  );
}

/** Reads out trouble and its end, but not every save. */
export function SaveAnnouncer({ state }: { state: DraftState }) {
  const { text, tone } = labelFor(state);
  return (
    <p role="status" className="sr-only">
      {tone === 'bad' ? `Your answers: ${text}` : ''}
    </p>
  );
}
