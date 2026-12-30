import 'server-only';

import { count, eq, inArray, or, sql } from 'drizzle-orm';

import { getDb, type Tx } from '../db';
import {
  account,
  portalApplication,
  portalEmail,
  portalEvent,
  portalFile,
  portalOfficer,
  portalReview,
  session,
  user,
} from '../db/schema';
import { bootstrapAdmins } from '../env';
import { getStore } from '../files/store';

/** How much there is of someone, by kind. Safe to print. */
export type PersonCounts = {
  applications: number;
  files: number;
  /** What officers wrote about them. */
  reviews: number;
  /** The history of their applications. */
  events: number;
  emails: number;
  sessions: number;
  accounts: number;
  /** Kept: what they wrote about others while they were an officer. */
  reviewsOfOthers: number;
};

export type DeletePersonResult =
  | {
      ok: true;
      counts: PersonCounts;
      /** Pathnames that are still in the store and that no row knows any more. */
      leftovers: string[];
    }
  /** `missing`: nobody signs in with this address. `officer`: remove the role first. */
  | { ok: false; reason: 'missing' | 'officer' };

async function isOfficer(tx: Tx, email: string): Promise<boolean> {
  if (bootstrapAdmins().includes(email)) return true;
  const rows = await tx
    .select({ email: portalOfficer.email })
    .from(portalOfficer)
    .where(eq(portalOfficer.email, email));
  return rows.length > 0;
}

/**
 * Removes one applicant for good, by the address they sign in with. Without
 * `confirm` it only counts. A current officer is refused. A former one is
 * deleted as an applicant, and what they wrote about others stays.
 */
export async function deletePerson(
  address: string,
  { confirm = false }: { confirm?: boolean } = {},
): Promise<DeletePersonResult> {
  const email = address.trim().toLowerCase();
  // A store that isn't set up must be found out before the rows are gone.
  const store = getStore();
  const pathnames: string[] = [];

  const db = await getDb();
  const result = await db.transaction(
    async (tx): Promise<DeletePersonResult> => {
      const [person] = await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(sql`lower(${user.email})`, email))
        // Nothing new can point at them until this is over.
        .for('update');
      if (!person) return { ok: false, reason: 'missing' };
      if (await isOfficer(tx, email)) return { ok: false, reason: 'officer' };

      const applications = await tx
        .select({ id: portalApplication.id })
        .from(portalApplication)
        .where(eq(portalApplication.userId, person.id))
        .for('update');
      const ids = applications.map(({ id }) => id);
      const isTheirFile = or(
        eq(portalFile.ownerUserId, person.id),
        inArray(portalFile.applicationId, ids),
      );
      const files = await tx
        .select({ pathname: portalFile.pathname })
        .from(portalFile)
        .where(isTheirFile);

      const owned = [
        ['reviews', portalReview, inArray(portalReview.applicationId, ids)],
        ['events', portalEvent, inArray(portalEvent.applicationId, ids)],
        ['emails', portalEmail, inArray(portalEmail.applicationId, ids)],
        ['sessions', session, eq(session.userId, person.id)],
        ['accounts', account, eq(account.userId, person.id)],
      ] as const;
      const counts: PersonCounts = {
        applications: ids.length,
        files: files.length,
        reviews: 0,
        events: 0,
        emails: 0,
        sessions: 0,
        accounts: 0,
        reviewsOfOthers: 0,
      };
      for (const [kind, table, isTheirs] of owned) {
        const [row] = await tx
          .select({ rows: count() })
          .from(table)
          .where(isTheirs);
        counts[kind] = row?.rows ?? 0;
      }
      const [written] = await tx
        .select({ rows: count() })
        .from(portalReview)
        .where(eq(portalReview.reviewerEmail, email));
      counts.reviewsOfOthers = written?.rows ?? 0;
      if (!confirm) return { ok: true, counts, leftovers: [] };

      await tx.delete(portalFile).where(isTheirFile);
      for (const [, table, isTheirs] of owned) {
        await tx.delete(table).where(isTheirs);
      }
      await tx
        .delete(portalApplication)
        .where(eq(portalApplication.userId, person.id));
      await tx.delete(user).where(eq(user.id, person.id));
      pathnames.push(...files.map(({ pathname }) => pathname));
      return { ok: true, counts, leftovers: [] };
    },
  );

  if (!result.ok || pathnames.length === 0) return result;
  // After the commit: if it had failed, the application would have lost its files.
  try {
    await store.delete(pathnames);
    return result;
  } catch {
    return { ...result, leftovers: pathnames };
  }
}
