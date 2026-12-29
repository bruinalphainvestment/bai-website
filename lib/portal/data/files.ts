import 'server-only';

import { randomUUID } from 'node:crypto';

import { and, count, eq, inArray } from 'drizzle-orm';

import { getDb } from '../db';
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

/** Stored files one person may have, over every cycle. */
export const MAX_FILES_PER_USER = 20;

export type UploadResult =
  | { ok: true; file: FileInfo }
  | { ok: false; reason: 'closed' | 'question' | 'size' | 'type' | 'quota' };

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

  // Stored before the transaction, so a slow upload never holds a row lock.
  const store = getStore();
  const pathname = `applications/${randomUUID()}.${kind}`;
  const contentType = UPLOAD_TYPES[kind];
  await store.put(pathname, bytes, contentType);

  const unused: string[] = [];
  let result: UploadResult;
  try {
    const db = await getDb();
    result = await db.transaction(async (tx): Promise<UploadResult> => {
      // Saves take the same lock, so none can start using a file removed here.
      const [row] = await tx
        .select({
          answers: portalApplication.answers,
          submittedAnswers: portalApplication.submittedAnswers,
        })
        .from(portalApplication)
        .where(eq(portalApplication.id, application.id))
        .for('update');
      if (!row || !isOpen()) return { ok: false, reason: 'closed' };

      const previous = await tx
        .select({ id: portalFile.id, pathname: portalFile.pathname })
        .from(portalFile)
        .where(
          and(
            eq(portalFile.applicationId, application.id),
            eq(portalFile.questionKey, questionKey),
          ),
        );
      const stale = previous.filter(
        ({ id }) =>
          id !== row.answers[questionKey] &&
          id !== row.submittedAnswers?.[questionKey],
      );
      if (stale.length > 0) {
        await tx.delete(portalFile).where(
          inArray(
            portalFile.id,
            stale.map(({ id }) => id),
          ),
        );
      }
      unused.push(...stale.map((file) => file.pathname));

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
