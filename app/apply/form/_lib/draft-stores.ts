import { onSignOut } from '../../_lib/sign-out';
import { postSave } from './api';
import { dropBackup, readBackups } from './backup';
import { DraftStore, type DraftSource } from './draft-store';
import { saveRequest } from './writes';

/**
 * The drafts this browser tab has open, by application. The Back button shows
 * the form with the data it first loaded with, however old that is, so what has
 * happened since must be kept somewhere that outlives the page component.
 */
const stores = new Map<string, DraftStore>();

/** The store for this person's application, kept from their last visit to the form. */
export function draftStoreFor(source: DraftSource): DraftStore {
  // The server renders for many people and must keep nothing.
  if (typeof window === 'undefined') return new DraftStore(source);

  const { id } = source.application;
  const known = stores.get(id);
  if (known && !known.isOutdatedBy(source)) {
    known.receive(source);
    return known;
  }
  known?.retire();
  const store = new DraftStore(source);
  stores.set(id, store);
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

/**
 * Saves what an earlier page left behind in this tab, without loading the form.
 * False when something isn't saved: where another page also changed the
 * application, only the form can ask which answers to keep.
 */
export async function saveBackups(account: string): Promise<boolean> {
  const left = readBackups(account).filter(
    ({ application }) => !stores.get(application)?.isStarted,
  );
  const saved = await Promise.all(
    left.map(async (backup) => {
      const reply = await postSave(saveRequest(backup)).catch(() => null);
      if (!reply?.ok || Object.keys(reply.errors).length > 0) return false;
      dropBackup(backup.application);
      return true;
    }),
  );
  return !saved.includes(false);
}
