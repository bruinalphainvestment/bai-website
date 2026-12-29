import 'server-only';

import { and, eq, inArray, lt, or } from 'drizzle-orm';
import { after } from 'next/server';

import { getDb, type Tx } from '../db';
import {
  portalApplication,
  portalEmail,
  type EmailKind,
  type EmailStatus,
} from '../db/schema';
import { emailConfig, portalUrl } from '../env';
import type { Cycle } from '../types';
import { sendEmail, type SendResult } from './cloudflare';
import { renderEmail } from './template';

/** Emails sent at the same time when an admin releases many decisions. */
const CONCURRENCY = 5;
/** After this, an attempt that never finished was cut off mid-send. */
const STALE_ATTEMPT_MS = 2 * 60 * 1000;

/** Known not to have gone out. Everything else needs an admin to decide. */
const SAFE_TO_SEND: EmailStatus[] = ['queued', 'failed'];
const ADMIN_MAY_RETRY: EmailStatus[] = [...SAFE_TO_SEND, 'skipped', 'unknown'];

/**
 * Records an email inside the caller's transaction, before anything is sent.
 * One row exists per application and kind, so calling twice gives the same id.
 */
export async function queueEmail(
  tx: Tx,
  email: { applicationId: string; kind: EmailKind; to: string },
): Promise<string> {
  await tx.insert(portalEmail).values(email).onConflictDoNothing();
  const [row] = await tx
    .select({ id: portalEmail.id })
    .from(portalEmail)
    .where(
      and(
        eq(portalEmail.applicationId, email.applicationId),
        eq(portalEmail.kind, email.kind),
      ),
    );
  if (!row) throw new Error('email row missing');
  return row.id;
}

/** Claims one row, sends it and records the outcome. Null when it isn't ours to send. */
async function deliver(
  id: string,
  cycle: Cycle,
  isAdminRetry: boolean,
): Promise<EmailStatus | null> {
  const db = await getDb();
  const attemptedAt = new Date();
  const staleBefore = new Date(attemptedAt.getTime() - STALE_ATTEMPT_MS);

  // One conditional update is the lock: of two callers, only one gets the row.
  const [email] = await db
    .update(portalEmail)
    .set({ status: 'sending', attemptedAt, error: null })
    .where(
      and(
        eq(portalEmail.id, id),
        isAdminRetry
          ? or(
              inArray(portalEmail.status, ADMIN_MAY_RETRY),
              and(
                eq(portalEmail.status, 'sending'),
                lt(portalEmail.attemptedAt, staleBefore),
              ),
            )
          : inArray(portalEmail.status, SAFE_TO_SEND),
      ),
    )
    .returning();
  if (!email) return null;

  const config = emailConfig();
  let result: SendResult | { status: 'skipped' } = { status: 'skipped' };
  if (config) {
    const [application] = await db
      .select({ name: portalApplication.applicantName })
      .from(portalApplication)
      .where(eq(portalApplication.id, email.applicationId));
    const copy =
      email.kind === 'received' ? cycle.emails.received : cycle.emails.update;
    result = await sendEmail(
      config,
      email.to,
      renderEmail(
        copy,
        { name: application?.name ?? '', cycle: cycle.title },
        `${portalUrl()}/status`,
      ),
    );
  }

  await db
    .update(portalEmail)
    .set({
      status: result.status,
      error: 'error' in result ? result.error : null,
      sentAt: result.status === 'sent' ? new Date() : null,
    })
    .where(eq(portalEmail.id, id));
  return result.status;
}

/** Sends the recorded emails that haven't gone out. Never throws. */
async function deliverAll(ids: string[], cycle: Cycle): Promise<void> {
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        await deliver(id, cycle, false);
      } catch {
        console.error('[portal] could not deliver email', id);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

/**
 * Sends after the response, so nobody waits for the mail service. Outside a
 * request (scripts and tests) there is no "after", so it sends right away.
 */
export async function deliverInBackground(
  ids: string[],
  cycle: Cycle,
): Promise<void> {
  if (ids.length === 0) return;
  const task = () => deliverAll(ids, cycle);
  try {
    after(task);
  } catch {
    await task();
  }
}

/** An admin sends one email again, knowing that an `unknown` one may arrive twice. */
export async function retryDelivery(
  id: string,
  cycle: Cycle,
): Promise<EmailStatus | null> {
  return deliver(id, cycle, true);
}
