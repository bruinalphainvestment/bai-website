/**
 * A copy of unsaved answers in this tab's session storage, one for each
 * application.
 */
import { KEY_PREFIX, tabStorage } from '../../_lib/tab-storage';
import type { UnsavedWork } from './writes';

const PREFIX = `${KEY_PREFIX}application-`;

export function writeBackup(work: UnsavedWork): void {
  tabStorage.write(PREFIX + work.application, JSON.stringify(work));
}

export function dropBackup(application: string): void {
  tabStorage.remove(PREFIX + application);
}

export function readBackup(application: string): UnsavedWork | null {
  const work = tabStorage.readJson(
    PREFIX + application,
  ) as Partial<UnsavedWork> | null;
  const isWhole =
    work?.answers &&
    work.pending &&
    typeof work.base?.version === 'number' &&
    work.application === application;
  return isWhole ? (work as UnsavedWork) : null;
}

/** This person's backups, for every application they have one for. */
export function readBackups(account: string): UnsavedWork[] {
  return tabStorage
    .keysFrom(PREFIX)
    .map((key) => readBackup(key.slice(PREFIX.length)))
    .filter((work) => work !== null)
    .filter((work) => work.account === account);
}
