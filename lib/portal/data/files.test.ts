import { isNotNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '../db';
import { portalFile, portalTransfer } from '../db/schema';
import { makeCycle, makeViewer, PDF, useTestDb } from '../db/testing';
import type { FileStore } from '../files/store';
import { UPLOAD_TYPES, type Cycle, type Viewer } from '../types';
import { getMine, getOrCreateDraft, saveDraft } from './applications';
import { MAX_FILES_PER_USER, uploadFile } from './files';
import {
  MAX_DOWNLOADED_BYTES_FOR_APPLICANTS,
  MAX_DOWNLOADS_FOR_APPLICANTS,
  MAX_DOWNLOADS_PER_DAY,
  MAX_STORED_BYTES,
  MAX_UPLOADS_PER_DAY,
  MAX_UPLOADS_PER_MONTH,
  MAX_UPLOADS_PER_PERSON,
  reserveDownload,
  storageNotice,
} from './usage';

const { put, remove } = vi.hoisted(() => ({
  put: vi.fn<FileStore['put']>(),
  remove: vi.fn<FileStore['delete']>(),
}));
vi.mock('../files/store', async () => {
  const { memoryStore } = await import('../db/testing');
  return { getStore: () => ({ ...memoryStore(), put, delete: remove }) };
});

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);

let db: Db;
let cycle: Cycle;
let viewer: Viewer;
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  db = await useTestDb();
  cycle = makeCycle();
  viewer = await makeViewer(db);
  put.mockReset().mockResolvedValue(undefined);
  remove.mockReset().mockResolvedValue(undefined);
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const upload = (who = viewer, questionKey = 'resume') =>
  uploadFile(who, cycle, { questionKey, filename: 'cv.pdf', bytes: PDF });

type Transfer = typeof portalTransfer.$inferInsert;
/** What there has been before, by nobody in particular unless it says so. */
async function before(times: number, transfer: Partial<Transfer> = {}) {
  await db.insert(portalTransfer).values(
    Array.from({ length: times }, () => ({
      kind: 'upload' as const,
      size: 1,
      createdAt: ago(HOUR),
      ...transfer,
    })),
  );
}

async function storedFiles(sizes: number[], questionKey?: string) {
  const application = await getOrCreateDraft(viewer, cycle);
  return db
    .insert(portalFile)
    .values(
      sizes.map((size, index) => ({
        ownerUserId: viewer.userId,
        applicationId: application?.id ?? '',
        questionKey: questionKey ?? `old-${index}`,
        pathname: `${questionKey}-${index}`,
        filename: 'cv.pdf',
        contentType: UPLOAD_TYPES.pdf,
        size,
      })),
    )
    .returning({ id: portalFile.id });
}

/** Files that may be in the store, by the uploads that remember them. */
const remembered = async () =>
  (
    await db
      .select({ pathname: portalTransfer.pathname })
      .from(portalTransfer)
      .where(isNotNull(portalTransfer.pathname))
  ).map(({ pathname }) => pathname);

describe('the upload limits for one person', () => {
  it('counts tries in the last 24 hours, whether or not a file came of them', async () => {
    const mine = { userId: viewer.userId };
    await before(MAX_UPLOADS_PER_DAY - 1, {
      ...mine,
      createdAt: ago(23 * HOUR),
    });
    await before(5, { ...mine, createdAt: ago(25 * HOUR) });
    put.mockRejectedValueOnce(new Error('store is down'));
    await expect(upload()).rejects.toThrow('store is down');

    expect(await upload()).toEqual({ ok: false, reason: 'quota' });
    expect(put).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
    // Nobody else is affected.
    expect(await upload(await makeViewer(db))).toMatchObject({ ok: true });
  });

  it('counts a month too, so that a few people can’t use up everyone’s', async () => {
    await before(MAX_UPLOADS_PER_PERSON - 1, {
      userId: viewer.userId,
      createdAt: ago(29 * DAY),
    });
    // Reading files doesn't count.
    await before(5, { userId: viewer.userId, kind: 'download' });
    expect(await upload()).toMatchObject({ ok: true });
    expect(await upload()).toEqual({ ok: false, reason: 'quota' });
    expect(await upload(await makeViewer(db))).toMatchObject({ ok: true });
  });

  it('gives the last place to only one of several at once', async () => {
    await before(MAX_UPLOADS_PER_DAY - 1, { userId: viewer.userId });
    const results = await Promise.all([upload(), upload(), upload()]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('checks the stored files before it sends another', async () => {
    await storedFiles(Array(MAX_FILES_PER_USER).fill(1));
    expect(await upload()).toEqual({ ok: false, reason: 'quota' });
    expect(put).not.toHaveBeenCalled();
    // A refusal costs nothing.
    expect(await db.select().from(portalTransfer)).toEqual([]);
  });

  it('still replaces a file that nothing uses when there are too many', async () => {
    await storedFiles(Array(MAX_FILES_PER_USER - 1).fill(1));
    expect(await upload()).toMatchObject({ ok: true });
    expect(await upload()).toMatchObject({ ok: true });
    expect(await db.select().from(portalFile)).toHaveLength(MAX_FILES_PER_USER);
  });
});

describe('the upload limits for the whole site', () => {
  it('stops before the monthly number, and says so without a name', async () => {
    await before(MAX_UPLOADS_PER_MONTH - 1, { createdAt: ago(29 * DAY) });
    expect(await upload()).toMatchObject({ ok: true });
    expect(await upload()).toEqual({ ok: false, reason: 'full' });
    expect(put).toHaveBeenCalledTimes(1);

    expect(logged).toHaveBeenCalledTimes(1);
    const line = String(logged.mock.calls[0]);
    expect(line).toContain('monthly upload limit');
    expect(line).not.toContain(viewer.userId);
    expect(line).not.toContain(viewer.email);
  });

  it('can be raised in the environment, and ignores nonsense there', async () => {
    await before(MAX_UPLOADS_PER_MONTH);
    vi.stubEnv('PORTAL_MAX_UPLOADS_PER_MONTH', 'lots');
    expect(await upload()).toEqual({ ok: false, reason: 'full' });
    vi.stubEnv(
      'PORTAL_MAX_UPLOADS_PER_MONTH',
      String(MAX_UPLOADS_PER_MONTH + 1),
    );
    expect(await upload()).toMatchObject({ ok: true });
    expect(await upload()).toEqual({ ok: false, reason: 'full' });
  });

  it('forgets what is over a month old, unless a file may be left of it', async () => {
    const old = { createdAt: ago(32 * DAY) };
    await before(MAX_UPLOADS_PER_MONTH, old);
    await before(1, { ...old, pathname: 'left-behind' });
    expect(await upload()).toMatchObject({ ok: true });
    expect(await db.select().from(portalTransfer)).toHaveLength(2);
    expect(await remembered()).toContain('left-behind');
  });

  it('stops before the store is full', async () => {
    await storedFiles([MAX_STORED_BYTES - PDF.byteLength + 1]);
    expect(await upload()).toEqual({ ok: false, reason: 'full' });
    expect(put).not.toHaveBeenCalled();
    expect(String(logged.mock.calls[0])).toContain('storage limit');
  });

  it('counts out the file that this one replaces, unless it is in use', async () => {
    const [old] = await storedFiles([MAX_STORED_BYTES], 'resume');
    const draft = await getMine(viewer, cycle.id);
    await saveDraft(viewer, cycle, {
      answers: { resume: old?.id },
      version: draft?.version ?? 0,
    });
    expect(await upload()).toEqual({ ok: false, reason: 'full' });
    await saveDraft(viewer, cycle, { answers: {}, version: 1 });
    expect(await upload()).toMatchObject({ ok: true });
  });

  it('counts uploads that are still under way, once each', async () => {
    // Room for this file and one byte.
    await storedFiles([MAX_STORED_BYTES - 2 * PDF.byteLength - 1]);
    let arrive = () => {};
    put.mockReturnValueOnce(
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    const slow = upload(await makeViewer(db));
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(await upload()).toMatchObject({ ok: true });
    const third = await makeViewer(db);
    expect(await upload(third)).toEqual({ ok: false, reason: 'full' });
    arrive();
    expect(await slow).toMatchObject({ ok: true });

    // An hour on, one that never arrived doesn't take up room for good.
    await db.delete(portalFile);
    const size = MAX_STORED_BYTES;
    await before(1, { size, pathname: 'lost', createdAt: ago(2 * HOUR) });
    expect(await upload(third)).toMatchObject({ ok: true });
    await before(1, { size, pathname: 'recent', createdAt: ago(1000) });
    expect(await upload(third)).toEqual({ ok: false, reason: 'full' });
  });
});

describe('files that may be left in the store', () => {
  it('are remembered until the store says that they are gone', async () => {
    expect(await upload()).toMatchObject({ ok: true });
    const first = await remembered();
    expect(first).toHaveLength(1);

    // The second replaces the first, which can't be deleted just now.
    remove.mockRejectedValueOnce(new Error('store is down'));
    expect(await upload()).toMatchObject({ ok: true });
    expect(await db.select().from(portalFile)).toHaveLength(1);
    expect(await remembered()).toEqual(expect.arrayContaining(first));
    expect(await remembered()).toHaveLength(2);

    // The third replaces the second.
    expect(await upload()).toMatchObject({ ok: true });
    expect(await remembered()).toHaveLength(2);
  });

  it('are remembered when neither sending nor deleting got an answer', async () => {
    put.mockRejectedValueOnce(new Error('timeout'));
    remove.mockRejectedValueOnce(new Error('timeout'));
    await expect(upload()).rejects.toThrow('timeout');
    expect(await remembered()).toEqual([put.mock.calls[0]?.[0]]);
  });
});

describe('reading files', () => {
  it('has a limit a day for each person, higher for officers', async () => {
    const officer = await makeViewer(db, 'reviewer');
    for (const [who, limit] of [
      [viewer, MAX_DOWNLOADS_PER_DAY.applicant],
      [officer, MAX_DOWNLOADS_PER_DAY.officer],
    ] as const) {
      const mine = { kind: 'download', userId: who.userId } as const;
      await before(limit - 1, mine);
      await before(50, { ...mine, createdAt: ago(25 * HOUR) });
      expect(await reserveDownload(who, 1)).toBeNull();
      expect(await reserveDownload(who, 1)).toBe('quota');
    }
    expect(await reserveDownload(await makeViewer(db), 1)).toBeNull();
  });

  it.each([
    ['number', { size: 1 }, MAX_DOWNLOADS_FOR_APPLICANTS],
    ['bytes', { size: MAX_DOWNLOADED_BYTES_FOR_APPLICANTS / 100 }, 100],
  ])('stops applicants before officers, by %s', async (_, transfer, times) => {
    const officer = await makeViewer(db, 'reviewer');
    await before(times - 1, { ...transfer, kind: 'download' });
    expect(await reserveDownload(viewer, transfer.size)).toBeNull();
    expect(await reserveDownload(viewer, transfer.size)).toBe('full');
    expect(String(logged.mock.calls[0])).not.toContain(viewer.userId);
    expect(await reserveDownload(officer, transfer.size)).toBeNull();
  });
});

describe('the notice for officers', () => {
  it('is empty until 70% of something is used', async () => {
    const officer = await makeViewer(db, 'reviewer');
    expect(await storageNotice(officer)).toBeNull();
    await before(MAX_UPLOADS_PER_MONTH * 0.7 - 1);
    expect(await storageNotice(officer)).toBeNull();
    await before(1);
    expect(await storageNotice(officer)).toEqual({
      kind: 'uploads',
      used: MAX_UPLOADS_PER_MONTH * 0.7,
      limit: MAX_UPLOADS_PER_MONTH,
    });
    await expect(storageNotice(viewer)).rejects.toThrow('Not allowed');
  });

  it('is about whatever is closest to its limit', async () => {
    const officer = await makeViewer(db, 'reviewer');
    await before(MAX_UPLOADS_PER_MONTH * 0.7);
    await storedFiles([MAX_STORED_BYTES * 0.8]);
    expect(await storageNotice(officer)).toEqual({
      kind: 'storedBytes',
      used: MAX_STORED_BYTES * 0.8,
      limit: MAX_STORED_BYTES,
    });
    await before(9, { kind: 'download', size: 1_000_000_000 });
    expect(await storageNotice(officer)).toEqual({
      kind: 'downloadedBytes',
      used: 9_000_000_000,
      limit: 10_000_000_000,
    });
    await before(9_500, { kind: 'download', size: 0 });
    expect(await storageNotice(officer)).toEqual({
      kind: 'downloads',
      used: 9_509,
      limit: 10_000,
    });
  });
});
