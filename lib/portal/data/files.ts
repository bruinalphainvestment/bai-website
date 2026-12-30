import 'server-only';

import { randomUUID } from 'node:crypto';

import { and, count, eq, inArray } from 'drizzle-orm';

import { getDb, type Tx } from '../db';
import { portalApplication, portalFile } from '../db/schema';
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
import { forgetFiles, reserveUpload } from './usage';

/** Stored files one person may have, over every cycle. */
export const MAX_FILES_PER_USER = 20;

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

async function countFiles(tx: Tx, viewer: Viewer): Promise<number> {
  const [stored] = await tx
    .select({ files: count() })
    .from(portalFile)
    .where(eq(portalFile.ownerUserId, viewer.userId));
  return stored?.files ?? 0;
}

/**
 * Takes files that no row knows any more out of the store. One that stays costs
 * space, and its `portal_transfer` row remembers whose it was.
 */
async function discard(pathnames: string[]): Promise<void> {
  if (pathnames.length === 0) return;
  try {
    await getStore().delete(pathnames);
    await forgetFiles(pathnames);
  } catch {
    console.error('[portal] could not delete unused files');
  }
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

  const store = getStore();
  const pathname = `applications/${randomUUID()}.${kind}`;
  const contentType = UPLOAD_TYPES[kind];
  const size = bytes.byteLength;

  const db = await getDb();
  const refusal = await db.transaction(async (tx) => {
    // This upload replaces these.
    const replaced = await unusedFiles(tx, application, questionKey);
    const kept = (await countFiles(tx, viewer)) - replaced.length;
    if (kept >= MAX_FILES_PER_USER) return 'quota';
    const freed = replaced.reduce((total, file) => total + file.size, 0);
    return reserveUpload(tx, viewer, { pathname, size, freed });
  });
  if (refusal) return { ok: false, reason: refusal };

  const unused: string[] = [];
  let result: UploadResult;
  try {
    // Before the transaction, so a slow upload never holds a row lock. Inside
    // the `try`, because one that timed out may have arrived.
    await store.put(pathname, bytes, contentType);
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
      if ((await countFiles(tx, viewer)) >= MAX_FILES_PER_USER) {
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
          size,
        })
        .returning();
      if (!file) throw new Error('file row missing');
      return { ok: true, file: toFileInfo(file) };
    });
  } catch (error) {
    await discard([pathname]);
    throw error;
  }

  if (!result.ok) unused.push(pathname);
  await discard(unused);
  return result;
}

/**
 * A file this viewer may read, or null for any other id. Owners read their own;
 * officers read what a submitted application contains, never a draft's file.
 */
export async function getReadableFile(
  viewer: Viewer,
  id: string,
): Promise<(FileInfo & { pathname: string; isOwn: boolean }) | null> {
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
  const isOwn = file.ownerUserId === viewer.userId;
  const isSubmitted = submittedAnswers?.[file.questionKey] === file.id;
  if (!isOwn && !(viewer.officer && isSubmitted)) return null;
  return { ...toFileInfo(file), pathname: file.pathname, isOwn };
}
