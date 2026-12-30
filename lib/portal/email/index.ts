import 'server-only';

import { and, eq, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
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
/**
 * A batch starts no send after this long. With the send's own timeout it ends
 * inside a minute, so a page that releases needs `maxDuration = 60`. What is
 * left stays `queued`, where the list shows it and resendUndelivered finds it.
 */
const BATCH_BUDGET_MS = 45_000;
/** The pause after a throttled send. It doubles each time in a row. */
const FIRST_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15_000;
/** Far past any batch: an attempt this old was cut off, and nothing this old still waits its turn. */
const STALE_MS = 2 * 60 * 1000;
const OUTCOME_TRIES = 3;

/** Known not to have gone out. Everything else needs an admin to decide. */
const SAFE_TO_SEND: EmailStatus[] = ['queued', 'failed'];
const ADMIN_MAY_RETRY: EmailStatus[] = [...SAFE_TO_SEND, 'skipped', 'unknown'];

export type NewEmail = { applicationId: string; kind: EmailKind; to: string };

/**
 * Records emails inside the caller's transaction, before anything is sent. One
 * row exists per application and kind, so asking twice gives the same ids and
 * sends once. `sendAgain` is for a new occasion of the same kind: someone
 * released to a stage they had before must hear about it.
 */
export async function queueEmails(
  tx: Tx,
  emails: NewEmail[],
  { sendAgain = false }: { sendAgain?: boolean } = {},
): Promise<string[]> {
  if (emails.length === 0) return [];
  const insert = tx.insert(portalEmail).values(emails);
  await (sendAgain
    ? insert.onConflictDoUpdate({
        target: [portalEmail.applicationId, portalEmail.kind],
        set: {
          to: sql`excluded."to"`,
          status: 'queued',
          error: null,
          queuedAt: new Date(),
          attemptedAt: null,
          sentAt: null,
        },
      })
    : insert.onConflictDoNothing());
  const rows = await tx
    .select({
      id: portalEmail.id,
      applicationId: portalEmail.applicationId,
      kind: portalEmail.kind,
    })
    .from(portalEmail)
    .where(
      inArray(
        portalEmail.applicationId,
        emails.map(({ applicationId }) => applicationId),
      ),
    );
  const wanted = new Set(
    emails.map(({ applicationId, kind }) => `${applicationId} ${kind}`),
  );
  return rows
    .filter(({ applicationId, kind }) => wanted.has(`${applicationId} ${kind}`))
    .map(({ id }) => id);
}

/** The columns that say how an email is doing, also when the table has an alias. */
type StatusColumns = Record<'status' | 'queuedAt' | 'attemptedAt', AnyPgColumn>;

/** An attempt that started too long ago to still be running. */
function isStuck(email: StatusColumns = portalEmail): SQL | undefined {
  return and(
    eq(email.status, 'sending'),
    lt(email.attemptedAt, new Date(Date.now() - STALE_MS)),
  );
}

/** Still waiting although its batch is long over, so nobody is going to send it. */
function isMissed(email: StatusColumns): SQL | undefined {
  return and(
    eq(email.status, 'queued'),
    lt(email.queuedAt, new Date(Date.now() - STALE_MS)),
  );
}

/** What resendUndelivered may put back in the queue: only what never went out. */
export function isUndelivered(): SQL | undefined {
  return inArray(portalEmail.status, [...SAFE_TO_SEND, 'skipped']);
}

/**
 * The status for officers. A cut-off attempt may have arrived: `unknown`. One
 * that was left in the queue never went out: `failed`.
 */
export function shownStatus(
  email: StatusColumns = portalEmail,
): SQL<EmailStatus> {
  return sql<EmailStatus>`case when ${isStuck(email)} then 'unknown' when ${isMissed(email)} then 'failed' else ${email.status} end`;
}

type Delivery = {
  /** Null when it wasn't ours to send. */
  status: EmailStatus | null;
  /** Set when the mail service asked to slow down; the email is queued again. */
  retryAfterMs?: number;
};

async function attempt(
  email: typeof portalEmail.$inferSelect,
  cycle: Cycle,
): Promise<SendResult | { status: 'skipped' }> {
  const config = emailConfig();
  if (!config) return { status: 'skipped' };
  const db = await getDb();
  const [application] = await db
    .select({ name: portalApplication.applicantName })
    .from(portalApplication)
    .where(eq(portalApplication.id, email.applicationId));
  const copy =
    email.kind === 'received' ? cycle.emails.received : cycle.emails.update;
  return sendEmail(
    config,
    email.to,
    renderEmail(
      copy,
      { name: application?.name ?? '', cycle: cycle.title },
      `${portalUrl()}/status`,
    ),
  );
}

/** Tries again after a dropped connection, so a sent email isn't left `sending`. */
async function insist(work: () => Promise<unknown>): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      await work();
      return;
    } catch (error) {
      if (tries === OUTCOME_TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * tries));
    }
  }
}

/** Claims one row, sends it and records the outcome. */
async function deliver(
  id: string,
  cycle: Cycle,
  isAdminRetry: boolean,
): Promise<Delivery> {
  const db = await getDb();
  const attemptedAt = new Date();

  // One conditional update is the lock: of two callers, only one gets the row.
  const [email] = await db
    .update(portalEmail)
    .set({ status: 'sending', attemptedAt, error: null })
    .where(
      and(
        eq(portalEmail.id, id),
        isAdminRetry
          ? or(inArray(portalEmail.status, ADMIN_MAY_RETRY), isStuck())
          : inArray(portalEmail.status, SAFE_TO_SEND),
      ),
    )
    .returning();
  if (!email) return { status: null };

  const result = await attempt(email, cycle);
  const isThrottled = result.status === 'throttled';
  const status: EmailStatus = isThrottled ? 'queued' : result.status;
  await insist(() =>
    db
      .update(portalEmail)
      .set({
        status,
        error: isThrottled
          ? 'throttled'
          : 'error' in result
            ? result.error
            : null,
        sentAt: status === 'sent' ? new Date() : null,
      })
      // Not if a later attempt has taken the row over from this one.
      .where(
        and(eq(portalEmail.id, id), eq(portalEmail.attemptedAt, attemptedAt)),
      ),
  );
  return isThrottled
    ? { status, retryAfterMs: result.retryAfterMs }
    : { status };
}

/** Sends the recorded emails that haven't gone out. Never throws. */
async function deliverAll(ids: string[], cycle: Cycle): Promise<void> {
  const deadline = Date.now() + BATCH_BUDGET_MS;
  const queue = [...ids];
  // Shared, so one throttled send slows down every worker.
  let resumeAt = 0;
  let backoff = FIRST_BACKOFF_MS;

  const worker = async () => {
    while (queue.length > 0) {
      const now = Date.now();
      if (Math.max(now, resumeAt) >= deadline) return;
      if (resumeAt > now) {
        await new Promise((resolve) => setTimeout(resolve, resumeAt - now));
        continue;
      }

      const id = queue.shift();
      if (!id) return;
      try {
        const { retryAfterMs } = await deliver(id, cycle, false);
        if (retryAfterMs === undefined) {
          backoff = FIRST_BACKOFF_MS;
          continue;
        }
        queue.push(id);
        // Sends that were already under way don't each lengthen the pause.
        if (resumeAt <= Date.now()) {
          resumeAt = Date.now() + Math.max(retryAfterMs, backoff);
          backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
        }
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
  return (await deliver(id, cycle, true)).status;
}
