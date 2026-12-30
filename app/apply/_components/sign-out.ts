import { endSession } from '@/lib/portal/auth-client';

/** Work on a page that has to be finished, then forgotten, when someone signs out. */
export type SignOutTask = {
  /**
   * Saves what isn't saved yet. False when something still isn't, and they are
   * asked before it is lost. Failing or taking too long counts as false.
   */
  save: () => Promise<boolean>;
  /**
   * The session is over. Drops every copy in memory and in storage, and from
   * now on writes nothing, not even as the page unloads, and doesn't ask
   * whether to leave.
   */
  clear: () => void;
};

/** Every key the portal puts in session storage starts with this. */
const STORAGE_PREFIX = 'bai-';

/** Nobody should stare at "Signing out" for longer, also when code won't load. */
const SAVE_LIMIT_MS = 15_000;

const tasks = new Set<SignOutTask>();

/** Takes part in signing out, from any page. Returns a function that stops it. */
export function onSignOut(task: SignOutTask): () => void {
  tasks.add(task);
  return () => {
    tasks.delete(task);
  };
}

/**
 * Saves, ends the session, clears what this tab kept, and loads the landing
 * page. Resolves only when it stopped: `unsaved` when something couldn't be
 * saved, which `force` skips, and `failed` when they are still signed in.
 */
export async function signOut({
  force = false,
}: { force?: boolean } = {}): Promise<'unsaved' | 'failed'> {
  if (!force) {
    const saved = await Promise.all([...tasks].map(saveInTime));
    if (saved.includes(false)) return 'unsaved';
  }
  if (!(await endSession())) return 'failed';

  for (const task of tasks) task.clear();
  clearStorage();
  window.location.replace('/');
  // The page is on its way out, so there is nothing to come back to.
  return new Promise(() => {});
}

async function saveInTime(task: SignOutTask): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), SAVE_LIMIT_MS);
  });
  try {
    return await Promise.race([task.save(), tooLate]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Also what a page they have since left kept in this tab. */
function clearStorage(): void {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is off, so nothing was kept.
  }
}
