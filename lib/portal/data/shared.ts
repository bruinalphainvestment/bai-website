import 'server-only';

import { z } from 'zod';

import type { Tx } from '../db';
import { portalEvent, portalFile } from '../db/schema';
import type { Viewer } from '../types';

/** The caller isn't allowed to do this. Pages check first, so reaching it is a bug or an attack. */
export class ForbiddenError extends Error {
  constructor() {
    super('Not allowed');
    this.name = 'ForbiddenError';
  }
}

export function requireRole(viewer: Viewer, role: 'officer' | 'admin'): void {
  if (role === 'admin' ? viewer.officer !== 'admin' : !viewer.officer) {
    throw new ForbiddenError();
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
  | 'emailResend'
  | 'officerAdd'
  | 'officerRemove'
  | 'export';

export type NewEvent = {
  applicationId?: string;
  actor: string;
  type: EventType;
  data?: Record<string, unknown>;
};

/** Adds to the audit trail, in the transaction that makes the change. No answers or notes. */
export async function recordEvents(tx: Tx, events: NewEvent[]): Promise<void> {
  if (events.length > 0) await tx.insert(portalEvent).values(events);
}

export async function recordEvent(tx: Tx, event: NewEvent): Promise<void> {
  await recordEvents(tx, [event]);
}
