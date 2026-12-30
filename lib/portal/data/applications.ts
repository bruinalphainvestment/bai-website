import 'server-only';

import { isDeepStrictEqual } from 'node:util';

import { and, eq, inArray } from 'drizzle-orm';

import { getDb, type Tx } from '../db';
import { portalApplication, portalFile } from '../db/schema';
import { deliverInBackground, queueEmails } from '../email';
import { cycleState } from '../form/cycle-state';
import { validateAnswers } from '../form/validate';
import type {
  Answers,
  Cycle,
  FieldErrors,
  FormSection,
  Stage,
  Viewer,
} from '../types';
import { isId, recordEvent, toFileInfo, type FileInfo } from './shared';

type Row = typeof portalApplication.$inferSelect;

/**
 * An application as its owner may see it: safe to pass to the browser. It has
 * no internal stage, scores or notes. Dates are ISO strings.
 */
export type MyApplication = {
  id: string;
  cycleId: string;
  /** The live draft. */
  answers: Answers;
  /** Send it back with the next save. */
  version: number;
  savedAt: string;
  /** The latest submission; null until there is one. */
  submittedAt: string | null;
  submittedAnswers: Answers | null;
  submittedForm: FormSection[] | null;
  /** The draft has moved on since it was submitted. */
  hasUnsubmittedChanges: boolean;
  /** The last stage an admin released; `applied` from the first submission. */
  releasedStage: Stage | null;
  /** When it was released; null while it is only `applied`. */
  releasedAt: string | null;
  /** Uploads by file id, which is what a file question's answer holds. */
  files: Record<string, FileInfo>;
};

export type SaveInput = { answers: unknown; version: number };

export type SaveResult =
  /** Saved. `errors` has fields that were cut or dropped. */
  | { ok: true; version: number; savedAt: string; errors: FieldErrors }
  | { ok: false; reason: 'closed' | 'missing' }
  /** Someone saved a newer version, in another tab or on another device. */
  | { ok: false; reason: 'conflict'; application: MyApplication };

export type SubmitResult =
  | { ok: true; application: MyApplication }
  | { ok: false; reason: 'closed' | 'missing' }
  | { ok: false; reason: 'conflict'; application: MyApplication }
  | { ok: false; reason: 'invalid'; errors: FieldErrors };

function isOpen(cycle: Cycle): boolean {
  return cycleState(cycle, new Date()) === 'open';
}

/** Drops empty answers: a draft keeps them and a submission doesn't. */
function withoutEmpty(answers: Answers): Answers {
  return Object.fromEntries(
    Object.entries(answers).filter(
      ([, value]) => value !== false && (value === true || value.length > 0),
    ),
  );
}

/** Built field by field, so a new column stays private until someone adds it here. */
async function toMine(tx: Tx, row: Row): Promise<MyApplication> {
  const files = await tx
    .select()
    .from(portalFile)
    .where(eq(portalFile.applicationId, row.id));
  return {
    id: row.id,
    cycleId: row.cycleId,
    answers: row.answers,
    version: row.version,
    savedAt: row.savedAt.toISOString(),
    submittedAt: row.submittedAt?.toISOString() ?? null,
    submittedAnswers: row.submittedAnswers,
    submittedForm: row.submittedForm,
    hasUnsubmittedChanges:
      row.submittedAnswers !== null &&
      !isDeepStrictEqual(
        withoutEmpty(row.answers),
        withoutEmpty(row.submittedAnswers),
      ),
    releasedStage: row.releasedStage,
    releasedAt: row.releasedAt?.toISOString() ?? null,
    files: Object.fromEntries(files.map((file) => [file.id, toFileInfo(file)])),
  };
}

/** The viewer's own row. No function takes an application id from an applicant. */
function ownedBy(viewer: Viewer, cycleId: string) {
  return and(
    eq(portalApplication.userId, viewer.userId),
    eq(portalApplication.cycleId, cycleId),
  );
}

/** Reads the row and keeps every other writer out until the transaction ends. */
async function lockMine(
  tx: Tx,
  viewer: Viewer,
  cycleId: string,
): Promise<Row | undefined> {
  const [row] = await tx
    .select()
    .from(portalApplication)
    .where(ownedBy(viewer, cycleId))
    .for('update');
  return row;
}

/** The viewer's application for one cycle, or null. Works after the cycle closes. */
export async function getMine(
  viewer: Viewer,
  cycleId: string,
): Promise<MyApplication | null> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(portalApplication)
      .where(ownedBy(viewer, cycleId));
    return row ? toMine(tx, row) : null;
  });
}

/** Starts an application if there is none. Null when there is none and the cycle isn't open. */
export async function getOrCreateDraft(
  viewer: Viewer,
  cycle: Cycle,
): Promise<MyApplication | null> {
  const existing = await getMine(viewer, cycle.id);
  if (existing || !isOpen(cycle)) return existing;

  const db = await getDb();
  await db
    .insert(portalApplication)
    .values({
      cycleId: cycle.id,
      userId: viewer.userId,
      applicantName: viewer.name,
      applicantEmail: viewer.email,
    })
    .onConflictDoNothing();
  return getMine(viewer, cycle.id);
}

/**
 * Takes out answers that name a file which isn't this applicant's, for this
 * application and this question.
 */
async function checkFiles(
  tx: Tx,
  row: Row,
  cycle: Cycle,
  checked: { answers: Answers; errors: FieldErrors },
): Promise<{ answers: Answers; errors: FieldErrors }> {
  const answers = { ...checked.answers };
  const errors = { ...checked.errors };
  const answered = cycle.sections
    .flatMap((section) => section.questions)
    .filter(({ type, key }) => type === 'file' && answers[key]);
  if (answered.length === 0) return { answers, errors };

  const ids = answered.map(({ key }) => answers[key]).filter(isId);
  const files =
    ids.length === 0
      ? []
      : await tx
          .select()
          .from(portalFile)
          .where(
            and(
              inArray(portalFile.id, ids),
              eq(portalFile.ownerUserId, row.userId),
              eq(portalFile.applicationId, row.id),
            ),
          );
  for (const { key } of answered) {
    const isTheirs = files.some(
      (file) => file.id === answers[key] && file.questionKey === key,
    );
    if (isTheirs) continue;
    delete answers[key];
    errors[key] = 'Upload this file again.';
  }
  return { answers, errors };
}

/**
 * Saves the draft. `version` must be the one last seen, so two tabs can't
 * silently overwrite each other. Repeating a save that already worked is fine.
 */
export async function saveDraft(
  viewer: Viewer,
  cycle: Cycle,
  input: SaveInput,
): Promise<SaveResult> {
  const db = await getDb();
  return db.transaction(async (tx): Promise<SaveResult> => {
    const row = await lockMine(tx, viewer, cycle.id);
    if (!isOpen(cycle)) return { ok: false, reason: 'closed' };
    if (!row) return { ok: false, reason: 'missing' };

    const { answers, errors } = await checkFiles(
      tx,
      row,
      cycle,
      validateAnswers(cycle.sections, input.answers, 'draft'),
    );
    if (row.version !== input.version) {
      return isDeepStrictEqual(row.answers, answers)
        ? {
            ok: true,
            version: row.version,
            savedAt: row.savedAt.toISOString(),
            errors,
          }
        : {
            ok: false,
            reason: 'conflict',
            application: await toMine(tx, row),
          };
    }

    const savedAt = new Date();
    const version = row.version + 1;
    await tx
      .update(portalApplication)
      .set({ answers, version, savedAt })
      .where(eq(portalApplication.id, row.id));
    return { ok: true, version, savedAt: savedAt.toISOString(), errors };
  });
}

/**
 * Submits, or submits again before the close date. Officers then see these
 * answers, with the form as it is now. The confirmation email goes out once per
 * application. Submitting the same answers twice is a success that changes nothing.
 */
export async function submit(
  viewer: Viewer,
  cycle: Cycle,
  input: SaveInput,
): Promise<SubmitResult> {
  const db = await getDb();
  const emailIds: string[] = [];

  const result = await db.transaction(async (tx): Promise<SubmitResult> => {
    const row = await lockMine(tx, viewer, cycle.id);
    if (!isOpen(cycle)) return { ok: false, reason: 'closed' };
    if (!row) return { ok: false, reason: 'missing' };

    const { answers, errors } = await checkFiles(
      tx,
      row,
      cycle,
      validateAnswers(cycle.sections, input.answers, 'submit'),
    );
    const isValid = Object.keys(errors).length === 0;
    const isAnswered =
      isValid && isDeepStrictEqual(row.submittedAnswers, answers);
    if (row.version !== input.version) {
      const isRepeat = isAnswered && isDeepStrictEqual(row.answers, answers);
      const application = await toMine(tx, row);
      return isRepeat
        ? { ok: true, application }
        : { ok: false, reason: 'conflict', application };
    }
    if (!isValid) return { ok: false, reason: 'invalid', errors };

    const now = new Date();
    // Officers already have exactly this, so there is nothing to tell them.
    const isSubmitted =
      isAnswered &&
      isDeepStrictEqual(row.submittedForm, cycle.sections) &&
      row.applicantName === viewer.name &&
      row.applicantEmail === viewer.email;
    if (isSubmitted) {
      if (isDeepStrictEqual(withoutEmpty(row.answers), answers)) {
        return { ok: true, application: await toMine(tx, row) };
      }
      // The draft had moved on and is now back at what was submitted.
      const [draft] = await tx
        .update(portalApplication)
        .set({ answers, version: row.version + 1, savedAt: now })
        .where(eq(portalApplication.id, row.id))
        .returning();
      if (!draft) throw new Error('application row missing');
      return { ok: true, application: await toMine(tx, draft) };
    }

    const [updated] = await tx
      .update(portalApplication)
      .set({
        applicantName: viewer.name,
        applicantEmail: viewer.email,
        answers,
        submittedAnswers: answers,
        submittedForm: cycle.sections,
        submittedAt: now,
        releasedStage: row.releasedStage ?? 'applied',
        version: row.version + 1,
        savedAt: now,
      })
      .where(eq(portalApplication.id, row.id))
      .returning();
    if (!updated) throw new Error('application row missing');

    await recordEvent(tx, {
      applicationId: row.id,
      actor: viewer.email,
      type: row.submittedAt ? 'resubmit' : 'submit',
    });
    emailIds.push(
      ...(await queueEmails(tx, [
        { applicationId: row.id, kind: 'received', to: viewer.email },
      ])),
    );
    return { ok: true, application: await toMine(tx, updated) };
  });

  await deliverInBackground(emailIds, cycle);
  return result;
}
