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
    save: async () => {
      try {
        store = await import('../review/_lib/review-store');
        return await store.saveDrafts(userId);
      } catch {
        // It didn't load, so nobody knows. Better to ask than to lose one.
        return false;
      }
    },
    // Without the store there is only the copy in storage, which goes anyway.
    clear: () => store?.forgetDrafts(userId),
  });
}
