import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '../db';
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
import {
  fromOnePage,
  makeCycle,
  makeViewer,
  PDF,
  storedPathnames,
  useTestDb,
} from '../db/testing';
import type { FileStore } from '../files/store';
import type { Viewer } from '../types';
import { getOrCreateDraft, submit } from './applications';
import { uploadFile } from './files';
import { addOfficer, removeOfficer } from './officers';
import { deletePerson, missingSettings } from './person';
import { saveReview, setStage } from './review';

const { broken } = vi.hoisted(() => ({
  broken: { delete: null as FileStore['delete'] | null },
}));
vi.mock('../files/store', async () => {
  const { memoryStore } = await import('../db/testing');
  return {
    getStore: () => {
      const store = memoryStore();
      return { ...store, delete: broken.delete ?? store.delete };
    },
  };
});

let db: Db;
let officer: Viewer;
beforeEach(async () => {
  db = await useTestDb();
  officer = await makeViewer(db, 'reviewer');
});
afterEach(() => {
  broken.delete = null;
  vi.unstubAllEnvs();
});

/** Someone with something in every table: a scored application with a file. */
async function applicant(viewer?: Viewer) {
  const person = viewer ?? (await makeViewer(db));
  const cycle = makeCycle();
  const draft = await getOrCreateDraft(person, cycle);
  const applicationId = draft?.id ?? '';
  const upload = await uploadFile(person, cycle, {
    questionKey: 'resume',
    filename: 'cv.pdf',
    bytes: PDF,
  });
  if (!upload.ok) throw new Error(upload.reason);
  await submit(person, cycle, {
    answers: { why: 'x', resume: upload.file.id },
    version: 0,
  });
  await saveReview(
    officer,
    fromOnePage({
      applicationId,
      round: 'application',
      score: 3,
      notes: 'private',
    } as const),
  );
  await db.insert(session).values({
    id: randomUUID(),
    userId: person.userId,
    token: randomUUID(),
    expiresAt: new Date(),
  });
  await db.insert(account).values({
    id: randomUUID(),
    userId: person.userId,
    accountId: randomUUID(),
    providerId: 'google',
  });
  return { person, applicationId };
}

const TABLES = {
  applications: portalApplication,
  files: portalFile,
  reviews: portalReview,
  events: portalEvent,
  emails: portalEmail,
  sessions: session,
  accounts: account,
  users: user,
};
async function everything() {
  const rows: Record<string, unknown[]> = {};
  for (const [name, table] of Object.entries(TABLES)) {
    rows[name] = await db.select().from(table);
  }
  return rows;
}

const officers = () => db.select().from(portalOfficer);

const ONE_EACH = {
  applications: 1,
  files: 1,
  reviews: 1,
  // The submission and the review.
  events: 2,
  emails: 1,
  sessions: 1,
  accounts: 1,
  reviewsOfOthers: 0,
  officerEntries: 0,
};

describe('deleting a person', () => {
  it('removes all of theirs and nothing of anyone else’s', async () => {
    await applicant();
    const before = await everything();
    const filesBefore = storedPathnames();
    const { person } = await applicant();

    // However they write it.
    const address = ` ${person.email.toUpperCase()} `;
    expect(await deletePerson(address, { confirm: true })).toEqual({
      ok: true,
      counts: ONE_EACH,
      leftovers: [],
    });
    expect(await everything()).toEqual(before);
    expect(storedPathnames()).toEqual(filesBefore);
    // The store has counted this upload, so the monthly limit still does.
    const uploads = await db.select().from(portalTransfer);
    expect(uploads).toHaveLength(2);
    expect(uploads.find(({ userId }) => userId === null)).toMatchObject({
      pathname: null,
    });

    expect(await deletePerson(person.email, { confirm: true })).toEqual({
      ok: false,
      reason: 'missing',
    });
  });

  it('only counts until it is confirmed', async () => {
    const { person } = await applicant();
    const before = await everything();
    const filesBefore = storedPathnames();
    expect(await deletePerson(person.email)).toMatchObject({
      ok: true,
      counts: ONE_EACH,
    });
    expect(await everything()).toEqual(before);
    expect(storedPathnames()).toEqual(filesBefore);
  });

  it('works for someone who only signed in', async () => {
    const person = await makeViewer(db);
    expect(await deletePerson(person.email, { confirm: true })).toMatchObject({
      ok: true,
      counts: { applications: 0, files: 0 },
    });
    expect(
      await db.select().from(user).where(eq(user.id, person.userId)),
    ).toEqual([]);
  });

  it('refuses a current officer', async () => {
    const { person } = await applicant();
    await db.insert(portalOfficer).values({
      email: person.email,
      role: 'reviewer',
      addedBy: 'setup',
    });
    const refused = { ok: false, reason: 'officer' };
    expect(await deletePerson(person.email, { confirm: true })).toEqual(
      refused,
    );
    await db.delete(portalOfficer);
    vi.stubEnv('PORTAL_ADMIN_EMAILS', person.email);
    expect(await deletePerson(person.email, { confirm: true })).toEqual(
      refused,
    );
    expect(await db.select().from(portalApplication)).toHaveLength(1);
  });

  it('keeps what former officers did, without their names', async () => {
    const boss = await makeViewer(db, 'admin');
    vi.stubEnv('PORTAL_ADMIN_EMAILS', boss.email);
    const second = await makeViewer(db, 'admin', 'Second Name');
    for (const { email } of [officer, second]) {
      await addOfficer(boss, { email, role: 'admin' });
    }
    await addOfficer(second, { email: 'new@example.com', role: 'reviewer' });

    const { applicationId } = await applicant();
    const review = { applicationId, round: 'application', score: 5 } as const;
    await saveReview(second, fromOnePage({ ...review, notes: 'good' }));
    await setStage(second, { applicationId, stage: 'applied' }, 'coffeeChat');
    await applicant(officer);
    const [saved] = await db
      .select({ updatedAt: portalReview.updatedAt })
      .from(portalReview)
      .where(eq(portalReview.reviewerEmail, officer.email));

    for (const { email } of [officer, second]) {
      await removeOfficer(boss, email);
      expect(await deletePerson(email, { confirm: true })).toMatchObject({
        ok: true,
        counts: { reviews: 0, reviewsOfOthers: 1 },
      });
    }
    const reviews = await db
      .select()
      .from(portalReview)
      .orderBy(portalReview.score);
    expect(reviews).toMatchObject([
      { applicationId, score: 3, reviewerName: 'Former officer', ...saved },
      {
        applicationId,
        score: 5,
        notes: 'good',
        reviewerName: 'Former officer',
      },
    ]);
    const names = reviews.map(({ reviewerEmail }) => reviewerEmail);
    expect(new Set(names).size).toBe(2);
    expect(names.every((name) => name.startsWith('former-officer-'))).toBe(
      true,
    );

    // The history still says that it was one and the same person.
    const events = await db.select().from(portalEvent);
    expect(events.find(({ type }) => type === 'stage')?.actor).toBe(names[1]);
    expect(events.filter(({ actor }) => actor === boss.email)).toHaveLength(4);
    const all = JSON.stringify([await everything(), await officers()]);
    for (const { email, name } of [officer, second]) {
      expect(all).not.toContain(email);
      if (name !== 'Test Person') expect(all).not.toContain(name);
    }
  });

  it('finds files that their application has lost', async () => {
    const { person } = await applicant();
    await db.insert(portalTransfer).values([
      {
        kind: 'upload',
        size: 1,
        userId: person.userId,
        pathname: 'lost-long-ago',
        createdAt: new Date('2026-01-01'),
      },
      {
        kind: 'upload',
        size: 1,
        userId: officer.userId,
        pathname: 'not-theirs',
      },
    ]);
    const deleted: string[] = [];
    broken.delete = async (pathnames) => {
      deleted.push(...pathnames);
    };
    expect(await deletePerson(person.email, { confirm: true })).toMatchObject({
      counts: { files: 2 },
      leftovers: [],
    });
    expect(deleted).toHaveLength(2);
    expect(deleted).toContain('lost-long-ago');
  });

  it('announces the files before it deletes anything, and only when confirmed', async () => {
    const { person } = await applicant();
    const announce = vi.fn();
    await deletePerson(person.email, { announce });
    expect(announce).not.toHaveBeenCalled();

    const [file] = await db.select().from(portalFile);
    const stopped = deletePerson(person.email, {
      confirm: true,
      announce: (pathnames) => {
        expect(pathnames).toEqual([file?.pathname]);
        throw new Error('interrupted');
      },
    });
    await expect(stopped).rejects.toThrow('interrupted');
    expect(await db.select().from(portalFile)).toEqual([file]);
    expect(storedPathnames()).toContain(file?.pathname);
  });

  it('needs the store and the admins for a real database', () => {
    vi.stubEnv('VERCEL', undefined);
    vi.stubEnv('PORTAL_URL', undefined);
    vi.stubEnv('PORTAL_DB', undefined);
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', undefined);
    vi.stubEnv('PORTAL_ADMIN_EMAILS', ' , ');
    expect(missingSettings()).toEqual([
      'BLOB_READ_WRITE_TOKEN',
      'PORTAL_ADMIN_EMAILS',
    ]);
    vi.stubEnv('PORTAL_DB', 'pglite');
    expect(missingSettings()).toEqual([]);
    vi.stubEnv('PORTAL_DB', undefined);
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'token');
    vi.stubEnv('PORTAL_ADMIN_EMAILS', 'admin@example.com');
    expect(missingSettings()).toEqual([]);
  });

  it('names the files that the store would not delete', async () => {
    const before = storedPathnames();
    const { person } = await applicant();
    const theirs = storedPathnames().filter((path) => !before.includes(path));
    broken.delete = async () => {
      throw new Error('store is down');
    };
    expect(await deletePerson(person.email, { confirm: true })).toMatchObject({
      ok: true,
      leftovers: theirs,
    });
    expect(await db.select().from(portalFile)).toEqual([]);
  });
});
