/**
 * What the portal keeps in this tab's session storage: work that isn't saved
 * yet, for after a reload or signing in again. Every key starts with
 * `KEY_PREFIX`, so that signing out can remove them all.
 *
 * Storage can be off or full. Then nothing is kept, and the page itself still
 * has everything, so none of these throw.
 */
export const KEY_PREFIX = 'bai-';

export function createTabStorage(getStorage: () => Storage) {
  function attempt<T>(action: (storage: Storage) => T, otherwise: T): T {
    try {
      return action(getStorage());
    } catch {
      return otherwise;
    }
  }

  return {
    read: (key: string): string | null =>
      attempt((storage) => storage.getItem(key), null),

    /** Null also when it isn't JSON. What it holds is for the caller to check. */
    readJson: (key: string): unknown =>
      attempt((storage) => JSON.parse(storage.getItem(key) ?? 'null'), null),

    write: (key: string, text: string): void =>
      attempt((storage) => storage.setItem(key, text), undefined),

    remove: (key: string): void =>
      attempt((storage) => storage.removeItem(key), undefined),

    keysFrom: (prefix: string): string[] =>
      attempt((storage) => Object.keys(storage), []).filter((key) =>
        key.startsWith(prefix),
      ),
  };
}

export const tabStorage = createTabStorage(() => sessionStorage);
