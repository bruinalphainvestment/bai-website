import { readBackups } from '../form/_lib/backup';
import { onSignOut } from './sign-out';

/**
 * Saves answers that the form left behind in this tab, when they sign out from
 * a page where the form isn't loaded. Its code loads only if there are any. An
 * open form saves itself, and signing out clears the storage.
 */
export function saveBackupsOnSignOut(userId: string): () => void {
  return onSignOut({
    save: async () => {
      if (readBackups(userId).length === 0) return true;
      const { saveBackups } = await import('../form/_lib/draft-stores');
      return saveBackups(userId);
    },
    clear: () => {},
  });
}
