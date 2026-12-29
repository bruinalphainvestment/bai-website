import 'server-only';

import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { getDb, type Tx } from '../db';
import { portalOfficer } from '../db/schema';
import { bootstrapAdmins } from '../env';
import type { OfficerRole, Viewer } from '../types';
import { ForbiddenError, recordEvent } from './shared';

export type Officer = {
  email: string;
  name: string | null;
  role: OfficerRole;
  addedBy: string | null;
  /** Set in PORTAL_ADMIN_EMAILS, so this page can't change or remove them. */
  isFixed: boolean;
};

export type OfficerChange =
  | { ok: true }
  | {
      ok: false;
      reason: 'invalid' | 'missing' | 'self' | 'lastAdmin' | 'fixed';
    };

/** Any fixed number: it names the lock that officer changes take turns on. */
const OFFICER_LOCK = 72_451_903;

function requireAdminRole(viewer: Viewer): void {
  if (viewer.officer !== 'admin') throw new ForbiddenError();
}

/**
 * Runs one officer change at a time and checks inside that the viewer is still
 * an admin. Otherwise two admins could remove each other at the same moment.
 */
async function changeOfficers(
  viewer: Viewer,
  change: (tx: Tx) => Promise<OfficerChange>,
): Promise<OfficerChange> {
  requireAdminRole(viewer);
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${OFFICER_LOCK}::bigint)`,
    );
    if (!(await adminEmails(tx)).has(viewer.email)) throw new ForbiddenError();
    return change(tx);
  });
}

async function adminEmails(tx: Tx): Promise<Set<string>> {
  const rows = await tx
    .select({ email: portalOfficer.email })
    .from(portalOfficer)
    .where(eq(portalOfficer.role, 'admin'));
  return new Set([...bootstrapAdmins(), ...rows.map(({ email }) => email)]);
}

/** Null when `email` may lose the admin role, or be removed. */
async function whyKeep(
  tx: Tx,
  viewer: Viewer,
  email: string,
): Promise<'self' | 'lastAdmin' | 'fixed' | null> {
  if (email === viewer.email) return 'self';
  if (bootstrapAdmins().includes(email)) return 'fixed';
  const admins = await adminEmails(tx);
  return admins.has(email) && admins.size === 1 ? 'lastAdmin' : null;
}

export async function listOfficers(viewer: Viewer): Promise<Officer[]> {
  requireAdminRole(viewer);
  const db = await getDb();
  const rows = await db
    .select()
    .from(portalOfficer)
    .orderBy(asc(portalOfficer.email));
  const fixed = bootstrapAdmins();
  const names = new Map(rows.map(({ email, name }) => [email, name]));
  return [
    ...fixed.map((email) => ({
      email,
      name: names.get(email) ?? null,
      role: 'admin' as const,
      addedBy: null,
      isFixed: true,
    })),
    ...rows
      .filter(({ email }) => !fixed.includes(email))
      .map(({ email, name, role, addedBy }) => ({
        email,
        name,
        role,
        addedBy,
        isFixed: false,
      })),
  ];
}

const officerSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  role: z.enum(['admin', 'reviewer']),
  name: z
    .string()
    .trim()
    .max(200)
    .transform((name) => name.replaceAll('\0', '') || null)
    .nullish()
    .transform((name) => name ?? null),
});
export type OfficerInput = z.input<typeof officerSchema>;

/** Adds an officer, or changes the role or name of one who is already there. */
export async function addOfficer(
  viewer: Viewer,
  input: OfficerInput,
): Promise<OfficerChange> {
  requireAdminRole(viewer);
  const parsed = officerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const { email, role, name } = parsed.data;

  return changeOfficers(viewer, async (tx) => {
    if (role !== 'admin') {
      const reason = await whyKeep(tx, viewer, email);
      if (reason) return { ok: false, reason };
    }
    await tx
      .insert(portalOfficer)
      .values({ email, role, name, addedBy: viewer.email })
      .onConflictDoUpdate({
        target: portalOfficer.email,
        set: { role, name },
      });
    await recordEvent(tx, {
      actor: viewer.email,
      type: 'officerAdd',
      data: { email, role },
    });
    return { ok: true };
  });
}

/** Takes effect on the officer's next request. Their reviews stay. */
export async function removeOfficer(
  viewer: Viewer,
  email: string,
): Promise<OfficerChange> {
  const target = email.trim().toLowerCase();
  return changeOfficers(viewer, async (tx) => {
    const reason = await whyKeep(tx, viewer, target);
    if (reason) return { ok: false, reason };
    const removed = await tx
      .delete(portalOfficer)
      .where(eq(portalOfficer.email, target))
      .returning({ email: portalOfficer.email });
    if (removed.length === 0) return { ok: false, reason: 'missing' };
    await recordEvent(tx, {
      actor: viewer.email,
      type: 'officerRemove',
      data: { email: target },
    });
    return { ok: true };
  });
}
