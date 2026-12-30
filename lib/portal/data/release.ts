import 'server-only';

import { and, eq, inArray, or, sql } from 'drizzle-orm';

import { getDb } from '../db';
import { portalApplication, portalEmail, type EmailStatus } from '../db/schema';
import {
  deliverInBackground,
  isUndelivered,
  queueEmails,
  retryDelivery,
} from '../email';
import type { Cycle, Viewer } from '../types';
import { isAboutReleasedStage, reviewable } from './applicants';
import { lockSeen, type LockedRow, type SeenStage } from './seen';
import { isId, recordEvent, recordEvents, requireRole } from './shared';

/** What only an admin does: showing applicants their stage, and their emails. */

export type ReleaseResult = {
  released: string[];
  skipped: {
    applicationId: string;
    /** `changed`: another officer moved it since. `alreadyReleased`: nothing to do. */
    reason: 'missing' | 'changed' | 'alreadyReleased';
  }[];
};

/**
 * Shows applicants their stage and emails each of them that there is an update.
 * An application whose stage isn't the one the admin saw is left alone and
 * returned.
 */
export async function releaseStages(
  viewer: Viewer,
  cycle: Cycle,
  items: SeenStage[],
): Promise<ReleaseResult> {
  requireRole(viewer, 'admin');
  const result: ReleaseResult = { released: [], skipped: [] };
  const emailIds: string[] = [];

  const db = await getDb();
  await db.transaction(async (tx) => {
    const releasing: LockedRow[] = [];
    const locked = await lockSeen(tx, viewer, cycle.id, items);
    for (const { applicationId, stage, row } of locked) {
      const skip = (reason: ReleaseResult['skipped'][number]['reason']) =>
        result.skipped.push({ applicationId, reason });
      if (!row) skip('missing');
      else if (row.stage !== stage) skip('changed');
      else if (row.releasedStage === stage) skip('alreadyReleased');
      else {
        releasing.push(row);
        result.released.push(applicationId);
      }
    }
    if (releasing.length === 0) return;

    // One statement each, however many there are, to hold the locks briefly.
    await tx
      .update(portalApplication)
      .set({
        // The rows are locked and `stage` is what the admin saw.
        releasedStage: sql`${portalApplication.stage}`,
        releasedAt: new Date(),
      })
      .where(
        inArray(
          portalApplication.id,
          releasing.map(({ id }) => id),
        ),
      );
    await recordEvents(
      tx,
      releasing.map((row) => ({
        applicationId: row.id,
        actor: viewer.email,
        type: 'release',
        data: { from: row.releasedStage, to: row.stage },
      })),
    );
    emailIds.push(
      ...(await queueEmails(
        tx,
        releasing.map((row) => ({
          applicationId: row.id,
          kind: `update:${row.stage}` as const,
          to: row.applicantEmail,
        })),
        { sendAgain: true },
      )),
    );
  });

  await deliverInBackground(emailIds, cycle);
  return result;
}

/**
 * Sends every confirmation, and every email about a currently released stage,
 * that didn't go out: never attempted, failed or skipped. An `unknown` one, or
 * one cut off mid-send, may have arrived, so it is left for retryEmail. Two
 * admins at once are safe: whoever claims a row first sends it, and the other
 * finds it taken.
 */
export async function resendUndelivered(
  viewer: Viewer,
  cycle: Cycle,
): Promise<{ requeued: number }> {
  requireRole(viewer, 'admin');
  const db = await getDb();
  const ids = await db.transaction(async (tx) => {
    const current = tx
      .select({ id: portalEmail.id })
      .from(portalEmail)
      .innerJoin(
        portalApplication,
        eq(portalApplication.id, portalEmail.applicationId),
      )
      .where(
        and(
          reviewable(viewer),
          eq(portalApplication.cycleId, cycle.id),
          or(isAboutReleasedStage, eq(portalEmail.kind, 'received')),
        ),
      );
    const rows = await tx
      .update(portalEmail)
      .set({ status: 'queued', error: null, queuedAt: new Date() })
      .where(and(isUndelivered(), inArray(portalEmail.id, current)))
      .returning({ id: portalEmail.id });
    if (rows.length > 0) {
      await recordEvent(tx, {
        actor: viewer.email,
        type: 'emailResend',
        data: { cycleId: cycle.id, emails: rows.length },
      });
    }
    return rows.map(({ id }) => id);
  });

  await deliverInBackground(ids, cycle);
  return { requeued: ids.length };
}

/**
 * Sends one email again, for an admin who saw that it failed. Null when it was
 * sent, is being sent, or isn't in this cycle. An `unknown` one may arrive
 * twice. `queued` means the mail service asked to wait: try again later.
 */
export async function retryEmail(
  viewer: Viewer,
  cycle: Cycle,
  emailId: string,
): Promise<EmailStatus | null> {
  requireRole(viewer, 'admin');
  if (!isId(emailId)) return null;

  const db = await getDb();
  const [email] = await db
    .select({
      applicationId: portalEmail.applicationId,
      kind: portalEmail.kind,
    })
    .from(portalEmail)
    .innerJoin(
      portalApplication,
      eq(portalApplication.id, portalEmail.applicationId),
    )
    .where(
      and(
        reviewable(viewer),
        eq(portalEmail.id, emailId),
        eq(portalApplication.cycleId, cycle.id),
      ),
    );
  if (!email) return null;

  const status = await retryDelivery(emailId, cycle);
  if (status) {
    await db.transaction((tx) =>
      recordEvent(tx, {
        applicationId: email.applicationId,
        actor: viewer.email,
        type: 'emailRetry',
        data: { kind: email.kind, status },
      }),
    );
  }
  return status;
}
