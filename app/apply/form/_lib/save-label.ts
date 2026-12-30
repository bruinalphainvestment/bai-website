import type { DraftState } from './draft-store';
import { isSending } from './uploads';

export type SaveLabel = { text: string; tone: 'calm' | 'done' | 'bad' };

/** Always what is true right now: "Saved" only once the server has it all. */
export function saveLabel(state: DraftState): SaveLabel {
  const { isUnsaved } = state;
  // Saving can stop, such as at the deadline, with everything already saved.
  if (state.clashes || (isUnsaved && (state.block || state.formChanged))) {
    return { text: 'Not saved', tone: 'bad' };
  }
  if (Object.keys(state.serverErrors).length > 0) {
    return { text: 'Not all saved', tone: 'bad' };
  }
  if (state.saving === 'retrying') {
    return isUnsaved
      ? { text: 'Not saved, trying again', tone: 'bad' }
      : { text: 'Can’t connect, trying again', tone: 'bad' };
  }
  if (Object.values(state.uploads).some(isSending)) {
    return { text: 'Uploading', tone: 'calm' };
  }
  switch (state.saving) {
    case 'checking':
      return { text: 'Checking', tone: 'calm' };
    case 'waiting':
    case 'sending':
      return { text: 'Saving', tone: 'calm' };
    case 'idle':
      return isUnsaved
        ? { text: 'Not saved', tone: 'bad' }
        : { text: 'Saved', tone: 'done' };
  }
}
