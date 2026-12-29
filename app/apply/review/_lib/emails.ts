import type { ListItem } from './list';

/** Released applicants, by what happened to the email that tells them. */
export type Undelivered = {
  /** On the way, or stuck there. */
  sending: number;
  /** Known not to have gone out. */
  notSent: number;
  /** May have arrived, so a person decides whether to send another. */
  unknown: { id: string; name: string }[];
};

export function findUndelivered(items: ListItem[]): Undelivered {
  const result: Undelivered = { sending: 0, notSent: 0, unknown: [] };
  for (const { id, name, updateEmail } of items) {
    switch (updateEmail?.status) {
      case 'queued':
      case 'sending':
        result.sending += 1;
        break;
      case 'failed':
      case 'skipped':
        result.notSent += 1;
        break;
      case 'unknown':
        result.unknown.push({ id, name });
        break;
      default:
        break;
    }
  }
  return result;
}
