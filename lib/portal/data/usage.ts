import 'server-only';

import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
} from 'drizzle-orm';

import { getDb, type Db, type Tx } from '../db';
import { portalFile, portalTransfer } from '../db/schema';
import { uploadLimitOverride } from '../env';
import type { Viewer } from '../types';
import { ForbiddenError } from './shared';

/**
 * What the portal takes from the file store. Vercel's free plan allows 2,000
 * uploads, 10,000 reads and 10 GB of reading a month, and holds 1 GB. Past any
 * of them it locks the store for 30 days, and then officers can't open a resume
 * either. So the portal stops first, and stops applicants before officers.
 */
const PLAN_DOWNLOADS = 10_000;
const PLAN_DOWNLOADED_BYTES = 10_000_000_000;
export const MAX_UPLOADS_PER_MONTH = 1_800;
export const MAX_STORED_BYTES = 900_000_000;
/** From here on only officers can open files. Their notice starts here too. */
const WARN_AT = 0.7;
export const MAX_DOWNLOADS_FOR_APPLICANTS = PLAN_DOWNLOADS * WARN_AT;
export const MAX_DOWNLOADED_BYTES_FOR_APPLICANTS =
  PLAN_DOWNLOADED_BYTES * WARN_AT;

/** For one person, so that a few can't use up what everyone shares. */
export const MAX_UPLOADS_PER_DAY = 30;
export const MAX_UPLOADS_PER_PERSON = 40;
export const MAX_DOWNLOADS_PER_DAY = { applicant: 30, officer: 500 };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The longest a calendar month can be. */
const MONTH_MS = 31 * DAY_MS;

/** Any fixed number: it names the lock that counting takes turns on. */
const USAGE_LOCK = 72_451_904;

function maxUploads(): number {
  return uploadLimitOverride() ?? MAX_UPLOADS_PER_MONTH;
}

/** `portal_transfer` rows that match, or the total of their sizes. */
const rowsWhere = (where: SQL | undefined) =>
  sql<number>`(count(*) filter (where ${where}))::int`;
const bytesWhere = (where: SQL | undefined) =>
  sql<number>`coalesce(sum(${portalTransfer.size}) filter (where ${where}), 0)::float8`;

/** Everything the limits are about, in one query. Nobody's own counts without an id. */
async function readUsage(db: Db | Tx, userId = '') {
  const ago = (ms: number) => new Date(Date.now() - ms);
  const isMine = eq(portalTransfer.userId, userId);
  const isToday = gt(portalTransfer.createdAt, ago(DAY_MS));
  const isUpload = eq(portalTransfer.kind, 'upload');
  const isDownload = eq(portalTransfer.kind, 'download');
  // On its way, so it has no `portal_file` row yet. An older one has failed.
  const isUnderWay = and(
    isUpload,
    gt(portalTransfer.createdAt, ago(HOUR_MS)),
    isNotNull(portalTransfer.pathname),
    sql`not exists (select 1 from ${portalFile} where ${portalFile}.pathname = ${portalTransfer}.pathname)`,
  );
  const [usage] = await db
    .select({
      uploads: rowsWhere(isUpload),
      myUploads: rowsWhere(and(isUpload, isMine)),
      myUploadsToday: rowsWhere(and(isUpload, isMine, isToday)),
      downloads: rowsWhere(isDownload),
      downloadedBytes: bytesWhere(isDownload),
      myDownloadsToday: rowsWhere(and(isDownload, isMine, isToday)),
      bytesUnderWay: bytesWhere(isUnderWay),
      storedBytes: sql<number>`(select coalesce(sum(${portalFile}.size), 0) from ${portalFile})::float8`,
    })
    .from(portalTransfer)
    .where(gt(portalTransfer.createdAt, ago(MONTH_MS)));
  if (!usage) throw new Error('usage missing');
  return usage;
}

/** One at a time, so that several at the same moment can't all take the last place. */
async function takeTurn(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${USAGE_LOCK}::bigint)`);
  // Too old to count, and with no file left to remember.
  await tx
    .delete(portalTransfer)
    .where(
      and(
        lt(portalTransfer.createdAt, new Date(Date.now() - MONTH_MS)),
        isNull(portalTransfer.pathname),
      ),
    );
}

/**
 * Counts an upload before it is made, because the store counts it even when it
 * comes to nothing. Returns why it must not be made, or null. `freed` is how
 * many bytes it replaces.
 */
export async function reserveUpload(
  tx: Tx,
  viewer: Viewer,
  upload: { pathname: string; size: number; freed: number },
): Promise<'quota' | 'full' | null> {
  const { pathname, size, freed } = upload;
  await takeTurn(tx);
  const usage = await readUsage(tx, viewer.userId);
  if (
    usage.myUploadsToday >= MAX_UPLOADS_PER_DAY ||
    usage.myUploads >= MAX_UPLOADS_PER_PERSON
  ) {
    return 'quota';
  }
  const stored = usage.storedBytes + usage.bytesUnderWay - freed;
  const isStoreFull = stored + size > MAX_STORED_BYTES;
  if (isStoreFull || usage.uploads >= maxUploads()) {
    const limit = isStoreFull ? 'storage' : 'monthly upload';
    console.error(
      `[portal] uploads are refused: the site reached its ${limit} limit`,
    );
    return 'full';
  }
  await tx
    .insert(portalTransfer)
    .values({ kind: 'upload', userId: viewer.userId, size, pathname });
  return null;
}

/** Forgets files that the store has confirmed are gone. */
export async function forgetFiles(pathnames: string[]): Promise<void> {
  if (pathnames.length === 0) return;
  const db = await getDb();
  await db
    .update(portalTransfer)
    .set({ pathname: null })
    .where(inArray(portalTransfer.pathname, pathnames));
}

/**
 * Counts a read before it is made. Returns why it must not be made, or null:
 * `quota` is this person's own limit for a day, and `full` everyone's for a
 * month, which stops applicants while officers still have room.
 */
export async function reserveDownload(
  viewer: Viewer,
  size: number,
): Promise<'quota' | 'full' | null> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await takeTurn(tx);
    const usage = await readUsage(tx, viewer.userId);
    const perDay =
      MAX_DOWNLOADS_PER_DAY[viewer.officer ? 'officer' : 'applicant'];
    if (usage.myDownloadsToday >= perDay) return 'quota';
    const isFull =
      usage.downloads >= MAX_DOWNLOADS_FOR_APPLICANTS ||
      usage.downloadedBytes + size > MAX_DOWNLOADED_BYTES_FOR_APPLICANTS;
    if (isFull && !viewer.officer) {
      console.error(
        '[portal] applicants can’t open files: the site is near its monthly download limit',
      );
      return 'full';
    }
    await tx
      .insert(portalTransfer)
      .values({ kind: 'download', userId: viewer.userId, size });
    return null;
  });
}

export type StorageNotice = {
  /**
   * `uploads` and `downloads` are numbers of files in the last 31 days;
   * `downloadedBytes` is over the same time, and `storedBytes` is right now.
   */
  kind: 'uploads' | 'storedBytes' | 'downloads' | 'downloadedBytes';
  used: number;
  /**
   * For uploads and stored bytes, where the portal stops everybody's uploads. For
   * downloads, where Vercel locks the store: applicants are stopped at 70% of it.
   */
  limit: number;
};

/** For officers: the limit that is closest, once it is at least 70% used. */
export async function storageNotice(
  viewer: Viewer,
): Promise<StorageNotice | null> {
  if (!viewer.officer) throw new ForbiddenError();
  const usage = await readUsage(await getDb());
  const all: StorageNotice[] = [
    { kind: 'uploads', used: usage.uploads, limit: maxUploads() },
    {
      kind: 'storedBytes',
      used: usage.storedBytes + usage.bytesUnderWay,
      limit: MAX_STORED_BYTES,
    },
    { kind: 'downloads', used: usage.downloads, limit: PLAN_DOWNLOADS },
    {
      kind: 'downloadedBytes',
      used: usage.downloadedBytes,
      limit: PLAN_DOWNLOADED_BYTES,
    },
  ];
  const share = ({ used, limit }: StorageNotice) => used / limit;
  const closest = all.reduce((a, b) => (share(b) > share(a) ? b : a));
  return share(closest) >= WARN_AT ? closest : null;
}
