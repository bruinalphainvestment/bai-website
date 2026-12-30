import 'server-only';

import { randomUUID } from 'node:crypto';

import {
  and,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';

import { getDb, type Tx } from '../db';
import {
  account,
  portalApplication,
  portalEmail,
  portalEvent,
  portalFile,
  portalOfficer,
  portalReview,
  portalTransfer,
  session,
  user,
} from '../db/schema';
import { blobToken, bootstrapAdmins, usesPglite } from '../env';
import { getStore } from '../files/store';
import { forgetFiles } from './usage';

/** How much there is of someone, by kind. Safe to print. */
export type PersonCounts = {
  applications: number;
  /** Also ones that no application has any more. */
  files: number;
  /** What officers wrote about them. */
  reviews: number;
  /** The history of their applications. */
  events: number;
  emails: number;
  sessions: number;
  accounts: number;
  /** Kept without their name: what they wrote about others as an officer. */
  reviewsOfOthers: number;
  /** Kept without their name: other things they did, or had done, as an officer. */
  officerEntries: number;
};

export type DeletePersonResult =
  | {
      ok: true;
      counts: PersonCounts;
      /** Pathnames that are still in the store and that nobody can reach any more. */
      leftovers: string[];
    }
  /** `missing`: nobody signs in with this address. `officer`: remove the role first. */
  | { ok: false; reason: 'missing' | 'officer' };

/**
 * What has to be in the environment to delete from a real database and isn't.
 * Without the token, the files would stay behind: on someone's own machine the
 * store is a local folder. Without the admins, one can't be told from an applicant.
 */
export function missingSettings(): string[] {
  if (usesPglite()) return [];
  return [
    ...(blobToken() ? [] : ['BLOB_READ_WRITE_TOKEN']),
    ...(bootstrapAdmins().length > 0 ? [] : ['PORTAL_ADMIN_EMAILS']),
  ];
}

async function isOfficer(tx: Tx, email: string): Promise<boolean> {
  if (bootstrapAdmins().includes(email)) return true;
  const rows = await tx
    .select({ email: portalOfficer.email })
    .from(portalOfficer)
    .where(eq(portalOfficer.email, email));
  return rows.length > 0;
}

/** Which rows are about someone. The first group goes, the second loses their name. */
function rowsOf(person: { id: string; email: string }, applications: string[]) {
  const { id, email } = person;
  return {
    owned: [
      [
        'reviews',
        portalReview,
        inArray(portalReview.applicationId, applications),
      ],
      ['events', portalEvent, inArray(portalEvent.applicationId, applications)],
      ['emails', portalEmail, inArray(portalEmail.applicationId, applications)],
      ['sessions', session, eq(session.userId, id)],
      ['accounts', account, eq(account.userId, id)],
    ],
    written: and(
      eq(portalReview.reviewerEmail, email),
      notInArray(portalReview.applicationId, applications),
    ),
    mentioned: and(
      or(
        eq(portalEvent.actor, email),
        eq(sql`${portalEvent.data} ->> 'email'`, email),
      ),
      or(
        isNull(portalEvent.applicationId),
        notInArray(portalEvent.applicationId, applications),
      ),
    ),
    added: eq(portalOfficer.addedBy, email),
  } as const;
}
type Rows = ReturnType<typeof rowsOf>;

async function countRows(
  tx: Tx,
  table: Rows['owned'][number][1] | typeof portalOfficer,
  where: ReturnType<typeof and>,
): Promise<number> {
  const [row] = await tx.select({ rows: count() }).from(table).where(where);
  return row?.rows ?? 0;
}

/**
 * Takes a former officer's name out of what stays. One new word for each person,
 * so that two of them can't become the same reviewer.
 */
async function anonymize(tx: Tx, email: string, rows: Rows): Promise<void> {
  const nobody = `former-officer-${randomUUID().slice(0, 8)}`;
  await tx
    .update(portalReview)
    .set({
      reviewerEmail: nobody,
      reviewerName: 'Former officer',
      // Not an edit, and pages compare it.
      updatedAt: sql`${portalReview.updatedAt}`,
    })
    .where(rows.written);
  await tx
    .update(portalEvent)
    .set({
      actor: sql`case when ${portalEvent.actor} = ${email} then ${nobody} else ${portalEvent.actor} end`,
      data: sql`case when ${portalEvent.data} ->> 'email' = ${email} then jsonb_set(${portalEvent.data}, '{email}', to_jsonb(${nobody}::text)) else ${portalEvent.data} end`,
    })
    .where(rows.mentioned);
  await tx.update(portalOfficer).set({ addedBy: nobody }).where(rows.added);
}

/**
 * Removes one applicant for good, by the address they sign in with. Without
 * `confirm` it only counts. A current officer is refused. A former one is
 * deleted as an applicant, and what they did as an officer stays without their
 * name. `announce` gets the pathnames before anything is deleted: if this is
 * interrupted after the commit, whoever ran it has the only list.
 */
export async function deletePerson(
  address: string,
  {
    confirm = false,
    announce,
  }: { confirm?: boolean; announce?: (pathnames: string[]) => void } = {},
): Promise<DeletePersonResult> {
  const email = address.trim().toLowerCase();
  // A store that isn't set up must be found out before the rows are gone.
  const store = getStore();
  let pathnames: string[] = [];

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
      // Some may have lost their row, or never had one, and still be stored.
      const sent = await tx
        .select({ pathname: portalTransfer.pathname })
        .from(portalTransfer)
        .where(
          and(
            eq(portalTransfer.userId, person.id),
            isNotNull(portalTransfer.pathname),
          ),
        );
      const found = [
        ...new Set(
          [...files, ...sent].flatMap(({ pathname }) => pathname ?? []),
        ),
      ];

      const rows = rowsOf({ id: person.id, email }, ids);
      const counts: PersonCounts = {
        applications: ids.length,
        files: found.length,
        reviews: 0,
        events: 0,
        emails: 0,
        sessions: 0,
        accounts: 0,
        reviewsOfOthers: await countRows(tx, portalReview, rows.written),
        officerEntries:
          (await countRows(tx, portalEvent, rows.mentioned)) +
          (await countRows(tx, portalOfficer, rows.added)),
      };
      for (const [kind, table, isTheirs] of rows.owned) {
        counts[kind] = await countRows(tx, table, isTheirs);
      }
      if (!confirm) return { ok: true, counts, leftovers: [] };

      pathnames = found;
      announce?.(found);
      await tx.delete(portalFile).where(isTheirFile);
      for (const [, table, isTheirs] of rows.owned) {
        await tx.delete(table).where(isTheirs);
      }
      await anonymize(tx, email, rows);
      await tx
        .delete(portalApplication)
        .where(eq(portalApplication.userId, person.id));
      await tx.delete(user).where(eq(user.id, person.id));
      return { ok: true, counts, leftovers: [] };
    },
  );

  if (!result.ok || pathnames.length === 0) return result;
  // After the commit: if it had failed, the application would have lost its files.
  try {
    await store.delete(pathnames);
  } catch {
    return { ...result, leftovers: pathnames };
  }
  await forgetFiles(pathnames);
  return result;
}
