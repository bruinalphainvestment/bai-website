/**
 * Signing out works from any page, also one that a reload or a link brought them
 * to with unsaved work left behind in this tab. These save that work. The code
 * that does it is big, so it loads only when someone signs out.
 */
import { readBackups } from '../form/_lib/backup';
import { onSignOut } from './sign-out';

type ReviewStore = typeof import('../review/_lib/review-store');

/** An applicant's answers. An open form saves itself. */
export function saveAnswersOnSignOut(userId: string): () => void {
  return onSignOut({
    save: async () => {
      if (readBackups(userId).length === 0) return true;
      const { saveBackups } = await import('../form/_lib/draft-stores');
      return saveBackups(userId);
    },
    // There is only the copy in storage, which goes anyway.
    clear: () => {},
  });
}

/**
 * An officer's reviews. Officers' pages do the same for themselves: the second
 * save waits for the first, and forgetting twice changes nothing.
 */
export function saveReviewsOnSignOut(userId: string): () => void {
  let store: ReviewStore | null = null;
  return onSignOut({
    // When it doesn't load, nobody knows whether there is anything. That counts
    // as unsaved: better to ask than to lose a review.
    save: async () => {
      store = await import('../review/_lib/review-store');
      return store.saveDrafts(userId);
    },
    clear: () => store?.forgetDrafts(userId),
  });
}
