import type { ListItem } from './list';

/**
 * The emails applicants should have by now: that their application arrived, and
 * that there is news about the stage they were released to.
 */
export type Undelivered = {
  /** On the way. The server says `failed` once that takes too long. */
  sending: number;
  /** Known not to have gone out. */
  notSent: number;
  /** Applicants with one that may have arrived, so a person decides about it. */
  unknown: { id: string; name: string }[];
};

export function findUndelivered(items: ListItem[]): Undelivered {
  const statuses = items.flatMap(({ receivedEmail, updateEmail }) => [
    receivedEmail?.status,
    updateEmail?.status,
  ]);
  const count = (...wanted: typeof statuses) =>
    statuses.filter((status) => status && wanted.includes(status)).length;
  return {
    sending: count('queued', 'sending'),
    notSent: count('failed', 'skipped'),
    unknown: items
      .filter(
        ({ receivedEmail, updateEmail }) =>
          receivedEmail?.status === 'unknown' ||
          updateEmail?.status === 'unknown',
      )
      .map(({ id, name }) => ({ id, name })),
  };
}
