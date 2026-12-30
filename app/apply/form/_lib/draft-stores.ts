import { onSignOut } from '../../_components/sign-out';
import { DraftStore, type DraftSource } from './draft-store';

/**
 * The drafts this browser tab has open. The Back button shows the form with the
 * data it first loaded with, however old that is, so what has happened since
 * must be kept somewhere that outlives the page component.
 */
const stores = new Map<string, DraftStore>();

/** The store for this person's application, kept from their last visit to the form. */
export function draftStoreFor(source: DraftSource): DraftStore {
  // The server renders for many people and must keep nothing.
  if (typeof window === 'undefined') return new DraftStore(source);

  const key = `${source.account} ${source.application.id}`;
  const known = stores.get(key);
  if (known && !known.isOutdatedBy(source)) {
    known.receive(source);
    return known;
  }
  known?.retire();
  const store = new DraftStore(source);
  stores.set(key, store);
  return store;
}

if (typeof window !== 'undefined') {
  onSignOut({
    save: async () => {
      const saved = await Promise.all(
        [...stores.values()].map((store) => store.finish()),
      );
      return !saved.includes(false);
    },
    clear: () => {
      for (const store of stores.values()) store.retire();
      stores.clear();
    },
  });
}
