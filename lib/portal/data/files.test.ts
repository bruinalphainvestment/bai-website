import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '../db';
import { portalFile, portalUpload } from '../db/schema';
import { makeCycle, makeViewer, PDF, useTestDb } from '../db/testing';
import type { FileStore } from '../files/store';
import { UPLOAD_TYPES, type Cycle, type Viewer } from '../types';
import { getMine, getOrCreateDraft, saveDraft } from './applications';
import {
  MAX_FILES_PER_USER,
  MAX_STORED_BYTES,
  MAX_UPLOADS_PER_DAY,
  MAX_UPLOADS_PER_MONTH,
  uploadFile,
} from './files';

const { put } = vi.hoisted(() => ({ put: vi.fn<FileStore['put']>() }));
vi.mock('../files/store', async () => {
  const { memoryStore } = await import('../db/testing');
  return { getStore: () => ({ ...memoryStore(), put }) };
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
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const upload = (who = viewer, questionKey = 'resume') =>
  uploadFile(who, cycle, { questionKey, filename: 'cv.pdf', bytes: PDF });

/** Uploads there have been before, by this person or by someone since deleted. */
async function uploaded(times: number, createdAt: Date, userId?: string) {
  await db
    .insert(portalUpload)
    .values(Array.from({ length: times }, () => ({ userId, createdAt })));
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

describe('the limits for one person', () => {
  it('counts tries in the last 24 hours, whether or not a file came of them', async () => {
    await uploaded(MAX_UPLOADS_PER_DAY - 1, ago(23 * HOUR), viewer.userId);
    await uploaded(5, ago(25 * HOUR), viewer.userId);
    put.mockRejectedValueOnce(new Error('store is down'));
    await expect(upload()).rejects.toThrow('store is down');

    expect(await upload()).toEqual({ ok: false, reason: 'quota' });
    expect(put).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
    // Nobody else is affected.
    expect(await upload(await makeViewer(db))).toMatchObject({ ok: true });
  });

  it('gives the last place to only one of several at once', async () => {
    await uploaded(MAX_UPLOADS_PER_DAY - 1, ago(HOUR), viewer.userId);
    const results = await Promise.all([upload(), upload(), upload()]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('checks the stored files before it sends another', async () => {
    await storedFiles(Array(MAX_FILES_PER_USER).fill(1));
    expect(await upload()).toEqual({ ok: false, reason: 'quota' });
    expect(put).not.toHaveBeenCalled();
    // A refusal costs nothing.
    expect(await db.select().from(portalUpload)).toEqual([]);
  });

  it('still replaces a file that nothing uses when there are too many', async () => {
    await storedFiles(Array(MAX_FILES_PER_USER - 1).fill(1));
    expect(await upload()).toMatchObject({ ok: true });
    expect(await upload()).toMatchObject({ ok: true });
    expect(await db.select().from(portalFile)).toHaveLength(MAX_FILES_PER_USER);
  });
});

describe('the limits for the whole site', () => {
  it('stops before the monthly number of uploads, and says so without a name', async () => {
    await uploaded(MAX_UPLOADS_PER_MONTH - 1, ago(29 * DAY));
    expect(await upload()).toMatchObject({ ok: true });
    expect(await upload()).toEqual({ ok: false, reason: 'full' });
    expect(put).toHaveBeenCalledTimes(1);

    expect(logged).toHaveBeenCalledTimes(1);
    const line = String(logged.mock.calls[0]);
    expect(line).toContain('monthly upload limit');
    expect(line).not.toContain(viewer.userId);
    expect(line).not.toContain(viewer.email);
  });

  it('forgets uploads that are over a month old', async () => {
    await uploaded(MAX_UPLOADS_PER_MONTH, ago(32 * DAY));
    expect(await upload()).toMatchObject({ ok: true });
    expect(await db.select().from(portalUpload)).toHaveLength(1);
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
});
