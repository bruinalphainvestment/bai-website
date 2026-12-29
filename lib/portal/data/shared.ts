import 'server-only';

import { z } from 'zod';

import type { Tx } from '../db';
import { portalEvent, portalFile } from '../db/schema';

/** The caller isn't allowed to do this. Pages check first, so reaching it is a bug or an attack. */
export class ForbiddenError extends Error {
  constructor() {
    super('Not allowed');
    this.name = 'ForbiddenError';
  }
}

/** False for anything Postgres would refuse to compare with a uuid. */
export function isId(value: unknown): value is string {
  return z.guid().safeParse(value).success;
}

/** What a page may know about an uploaded file. Read it at `/api/portal/files/<id>`. */
export type FileInfo = {
  id: string;
  questionKey: string;
  filename: string;
  contentType: string;
  size: number;
};

export function toFileInfo(row: typeof portalFile.$inferSelect): FileInfo {
  const { id, questionKey, filename, contentType, size } = row;
  return { id, questionKey, filename, contentType, size };
}

export type EventType =
  | 'submit'
  | 'resubmit'
  | 'review'
  | 'stage'
  | 'release'
  | 'emailRetry'
  | 'officerAdd'
  | 'officerRemove'
  | 'export';

/** Adds to the audit trail, in the transaction that makes the change. No answers or notes. */
export async function recordEvent(
  tx: Tx,
  event: {
    applicationId?: string;
    actor: string;
    type: EventType;
    data?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(portalEvent).values(event);
}
