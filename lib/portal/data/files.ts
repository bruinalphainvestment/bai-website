import 'server-only';

import { randomUUID } from 'node:crypto';

import { and, count, eq, gt, inArray, lt, sql } from 'drizzle-orm';

import { getDb, type Tx } from '../db';
import { portalApplication, portalFile, portalUpload } from '../db/schema';
import { cleanFilename, inspectUpload } from '../files/inspect';
import { getStore } from '../files/store';
import { cycleState } from '../form/cycle-state';
import {
  MAX_UPLOAD_BYTES,
  UPLOAD_TYPES,
  type Cycle,
  type Viewer,
} from '../types';
import { getOrCreateDraft } from './applications';
import { isId, toFileInfo, type FileInfo } from './shared';

/** Stored files one person may have, over every cycle. */
export const MAX_FILES_PER_USER = 20;
/** Uploads one person may make in 24 hours, kept or not. */
export const MAX_UPLOADS_PER_DAY = 30;

/**
 * Vercel's free plan takes 2,000 uploads a month and holds 1 GB. Past either it
 * locks the store for 30 days, and then officers can't open a resume either, so
 * the portal stops taking files first. If the plan changes, change these.
 */
export const MAX_UPLOADS_PER_MONTH = 1_800;
export const MAX_STORED_BYTES = 900_000_000;

const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest a calendar month can be. */
const MONTH_MS = 31 * DAY_MS;

/** Any fixed number: it names the lock that uploads take turns on. */
const UPLOAD_LOCK = 72_451_904;

export type UploadResult =
  | { ok: true; file: FileInfo }
  | {
      ok: false;
      reason:
        | 'closed'
        | 'question'
        | 'size'
        | 'type'
        /** This person has reached one of their own limits. */
        | 'quota'
        /** Everyone together has: nobody can upload for now. */
        | 'full';
    };

type Answered = Pick<
  typeof portalApplication.$inferSelect,
  'id' | 'answers' | 'submittedAnswers'
>;

/** Uploads for this question that neither the draft nor the submission uses. */
async function unusedFiles(tx: Tx, application: Answered, questionKey: string) {
  const files = await tx
    .select({
      id: portalFile.id,
      pathname: portalFile.pathname,
      size: portalFile.size,
    })
    .from(portalFile)
    .where(
      and(
        eq(portalFile.applicationId, application.id),
        eq(portalFile.questionKey, questionKey),
      ),
    );
  return files.filter(
    ({ id }) =>
      id !== application.answers[questionKey] &&
      id !== application.submittedAnswers?.[questionKey],
  );
}

/**
 * Counts an upload before it is made, because the store counts it even when it
 * comes to nothing. Returns why it must not be made, or null. One at a time, so
 * uploads at the same moment can't all take the last place.
 */
async function reserveUpload(
  viewer: Viewer,
  application: Answered,
  questionKey: string,
  bytes: number,
): Promise<'quota' | 'full' | null> {
  const now = Date.now();
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${UPLOAD_LOCK}::bigint)`);
    await tx
      .delete(portalUpload)
      .where(lt(portalUpload.createdAt, new Date(now - MONTH_MS)));

    const isRecentAndMine = and(
      eq(portalUpload.userId, viewer.userId),
      gt(portalUpload.createdAt, new Date(now - DAY_MS)),
    );
    const [uploads] = await tx
      .select({
        mine: sql<number>`(count(*) filter (where ${isRecentAndMine}))::int`,
        everyones: count(),
      })
      .from(portalUpload);
    const [stored] = await tx
      .select({
        mine: sql<number>`(count(*) filter (where ${eq(portalFile.ownerUserId, viewer.userId)}))::int`,
        bytes: sql<number>`coalesce(sum(${portalFile.size}), 0)::float8`,
      })
      .from(portalFile);
    if (!uploads || !stored) throw new Error('counts missing');

    // This upload replaces these.
    const unused = await unusedFiles(tx, application, questionKey);
    const kept = stored.mine - unused.length;
    if (kept >= MAX_FILES_PER_USER || uploads.mine >= MAX_UPLOADS_PER_DAY) {
      return 'quota';
    }

    const freed = unused.reduce((total, { size }) => total + size, 0);
    const isStoreFull = stored.bytes - freed + bytes > MAX_STORED_BYTES;
    if (isStoreFull || uploads.everyones >= MAX_UPLOADS_PER_MONTH) {
      const limit = isStoreFull ? 'storage' : 'monthly upload';
      console.error(
        `[portal] uploads are refused: the site reached its ${limit} limit`,
      );
      return 'full';
    }

    await tx.insert(portalUpload).values({ userId: viewer.userId });
    return null;
  });
}

/**
 * Stores a file for one question. It counts as an answer only once a save puts
 * its id there. Earlier uploads that neither the draft nor the submission uses
 * are removed.
 */
export async function uploadFile(
  viewer: Viewer,
  cycle: Cycle,
  input: { questionKey: string; filename: string; bytes: Buffer },
): Promise<UploadResult> {
  const { questionKey, bytes } = input;
  const isOpen = () => cycleState(cycle, new Date()) === 'open';

  if (!isOpen()) return { ok: false, reason: 'closed' };
  const isFileQuestion = cycle.sections.some((section) =>
    section.questions.some(
      ({ key, type }) => key === questionKey && type === 'file',
    ),
  );
  if (!isFileQuestion) return { ok: false, reason: 'question' };
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, reason: 'size' };
  const kind = inspectUpload(input.filename, bytes);
  if (!kind) return { ok: false, reason: 'type' };

  const application = await getOrCreateDraft(viewer, cycle);
  if (!application) return { ok: false, reason: 'closed' };
  const refusal = await reserveUpload(
    viewer,
    application,
    questionKey,
    bytes.byteLength,
  );
  if (refusal) return { ok: false, reason: refusal };

  // Stored before the transaction, so a slow upload never holds a row lock.
  const store = getStore();
  const pathname = `applications/${randomUUID()}.${kind}`;
  const contentType = UPLOAD_TYPES[kind];

  const unused: string[] = [];
  let result: UploadResult;
  try {
    // Inside, because one that timed out may have arrived.
    await store.put(pathname, bytes, contentType);
    const db = await getDb();
    result = await db.transaction(async (tx): Promise<UploadResult> => {
      // Saves take the same lock, so none can start using a file removed here.
      const [row] = await tx
        .select({
          id: portalApplication.id,
          answers: portalApplication.answers,
          submittedAnswers: portalApplication.submittedAnswers,
        })
        .from(portalApplication)
        .where(eq(portalApplication.id, application.id))
        .for('update');
      if (!row || !isOpen()) return { ok: false, reason: 'closed' };

      const stale = await unusedFiles(tx, row, questionKey);
      if (stale.length > 0) {
        await tx.delete(portalFile).where(
          inArray(
            portalFile.id,
            stale.map(({ id }) => id),
          ),
        );
      }
      unused.push(...stale.map((file) => file.pathname));

      // Again, for uploads that were under way at the same time.
      const [stored] = await tx
        .select({ files: count() })
        .from(portalFile)
        .where(eq(portalFile.ownerUserId, viewer.userId));
      if ((stored?.files ?? 0) >= MAX_FILES_PER_USER) {
        return { ok: false, reason: 'quota' };
      }

      const [file] = await tx
        .insert(portalFile)
        .values({
          ownerUserId: viewer.userId,
          applicationId: application.id,
          questionKey,
          pathname,
          filename: cleanFilename(input.filename, kind),
          contentType,
          size: bytes.byteLength,
        })
        .returning();
      if (!file) throw new Error('file row missing');
      return { ok: true, file: toFileInfo(file) };
    });
  } catch (error) {
    await store.delete([pathname]).catch(() => undefined);
    throw error;
  }

  if (!result.ok) unused.push(pathname);
  // The rows are gone, so nothing can reach these. A leftover only costs space.
  await store
    .delete(unused)
    .catch(() => console.error('[portal] could not delete unused files'));
  return result;
}

/**
 * A file this viewer may read, or null for any other id. Owners read their own;
 * officers read what a submitted application contains, never a draft's file.
 */
export async function getReadableFile(
  viewer: Viewer,
  id: string,
): Promise<(FileInfo & { pathname: string }) | null> {
  if (!isId(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({
      file: portalFile,
      submittedAnswers: portalApplication.submittedAnswers,
    })
    .from(portalFile)
    .innerJoin(
      portalApplication,
      eq(portalApplication.id, portalFile.applicationId),
    )
    .where(eq(portalFile.id, id));
  if (!row) return null;

  const { file, submittedAnswers } = row;
  const isOwner = file.ownerUserId === viewer.userId;
  const isSubmitted = submittedAnswers?.[file.questionKey] === file.id;
  if (!isOwner && !(viewer.officer && isSubmitted)) return null;
  return { ...toFileInfo(file), pathname: file.pathname };
}
