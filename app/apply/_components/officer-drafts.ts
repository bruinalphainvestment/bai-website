import { onSignOut } from './sign-out';

type ReviewStore = typeof import('../review/_lib/review-store');

/**
 * Saves an officer's unsaved reviews when they sign out from any page, also one
 * that a reload left behind in this tab. The review store loads only then, so
 * applicants never download it. Officers' pages do the same for themselves:
 * the second save waits for the first, and forgetting twice changes nothing.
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
    // Without the store there is only the copy in storage, which goes anyway.
    clear: () => store?.forgetDrafts(userId),
  });
}
