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
  portalUpload,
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
import { deletePerson } from './person';
import { saveReview } from './review';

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
    const uploads = await db.select().from(portalUpload);
    expect(uploads.map(({ userId }) => userId)).toContain(null);
    expect(uploads).toHaveLength(2);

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

  it('keeps what a former officer wrote about others', async () => {
    const { applicationId } = await applicant();
    await applicant(officer);
    // Nobody scores themselves, so the second review was refused.
    expect(await deletePerson(officer.email, { confirm: true })).toMatchObject({
      ok: true,
      counts: { applications: 1, reviews: 0, reviewsOfOthers: 1 },
    });
    expect(await db.select().from(portalReview)).toMatchObject([
      { applicationId, reviewerEmail: officer.email, score: 3 },
    ]);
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
