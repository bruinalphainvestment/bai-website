import 'server-only';

import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { getDb } from '../db';
import { portalApplication, portalReview } from '../db/schema';
import {
  MAX_NOTES,
  REVIEW_ROUNDS,
  STAGES,
  type ReviewRound,
  type Stage,
  type Viewer,
} from '../types';
import { reviewable, type Review } from './applicants';
import { isId, recordEvent, requireRole } from './shared';

/** What every officer writes: their own scores and notes, and an applicant's stage. */

const reviewSchema = z.object({
  applicationId: z.guid(),
  round: z.enum(REVIEW_ROUNDS),
  score: z.number().int().min(1).max(5).nullable().optional(),
  notes: z
    .string()
    .max(MAX_NOTES)
    // Postgres text can't hold a NUL.
    .transform((notes) => notes.replaceAll('\0', '').trim())
    .optional(),
  basedOn: z.iso.datetime().nullable(),
  edit: z.object({
    page: z.guid(),
    number: z.number().int().min(0).max(2_147_483_647),
  }),
});

/**
 * One autosave. Leave out `score` or `notes` when the page hasn't changed it,
 * but send every change that isn't confirmed yet.
 */
export type ReviewInput = {
  applicationId: string;
  round: ReviewRound;
  score?: number | null;
  notes?: string;
  /** `updatedAt` of the review the officer was editing; null when there was none. */
  basedOn: string | null;
  /** A new `page` id per page load, and a `number` that grows with each save. */
  edit: { page: string; number: number };
};

/** An officer's own review of one round, as it is stored. */
export type MyReview = Pick<Review, 'score' | 'notes' | 'updatedAt'>;

export type SaveReviewResult =
  | { ok: true; review: MyReview }
  /** `missing`: no such application, or not one this officer may review. */
  | { ok: false; reason: 'invalid' | 'missing' }
  /** Another page or device saved since. Nothing was written; this is what's stored. */
  | { ok: false; reason: 'conflict'; review: MyReview };

function toMyReview(row: typeof portalReview.$inferSelect): MyReview {
  return {
    score: row.score,
    notes: row.notes,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Adds or changes the viewer's own review for one round. It never overwrites
 * something the page hasn't seen. A page's own saves may arrive in any order:
 * the highest number wins, and an older one is answered without being written.
 */
export async function saveReview(
  viewer: Viewer,
  input: ReviewInput,
): Promise<SaveReviewResult> {
  requireRole(viewer, 'officer');
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const { applicationId, round, basedOn, edit, ...change } = parsed.data;

  const db = await getDb();
  return db.transaction(async (tx): Promise<SaveReviewResult> => {
    const [application] = await tx
      .select({ id: portalApplication.id })
      .from(portalApplication)
      .where(and(reviewable(viewer), eq(portalApplication.id, applicationId)))
      // Also makes two first saves of one review take turns.
      .for('update');
    if (!application) return { ok: false, reason: 'missing' };

    const [stored] = await tx
      .select()
      .from(portalReview)
      .where(
        and(
          eq(portalReview.applicationId, applicationId),
          eq(portalReview.reviewerEmail, viewer.email),
          eq(portalReview.round, round),
        ),
      );

    if (stored) {
      if (stored.editPage === edit.page) {
        if (edit.number <= (stored.editNumber ?? 0)) {
          return { ok: true, review: toMyReview(stored) };
        }
      } else if (
        basedOn === null ||
        stored.updatedAt.getTime() !== Date.parse(basedOn)
      ) {
        return { ok: false, reason: 'conflict', review: toMyReview(stored) };
      }
    }

    const values = {
      score:
        change.score === undefined ? (stored?.score ?? null) : change.score,
      notes: change.notes ?? stored?.notes ?? '',
      reviewerName: viewer.name,
      editPage: edit.page,
      editNumber: edit.number,
      // Always later than the last one, because pages compare it.
      updatedAt: new Date(
        Math.max(Date.now(), (stored?.updatedAt.getTime() ?? 0) + 1),
      ),
    };
    const [saved] = stored
      ? await tx
          .update(portalReview)
          .set(values)
          .where(eq(portalReview.id, stored.id))
          .returning()
      : await tx
          .insert(portalReview)
          .values({
            applicationId,
            round,
            reviewerEmail: viewer.email,
            ...values,
          })
          .returning();
    if (!saved) throw new Error('The review was not saved');

    // Notes save themselves every few words; one line in the history is enough.
    if (!stored || stored.score !== saved.score) {
      await recordEvent(tx, {
        applicationId,
        actor: viewer.email,
        type: 'review',
        data: { round, score: saved.score },
      });
    }
    return { ok: true, review: toMyReview(saved) };
  });
}

/**
 * Moves an application internally. The applicant sees nothing, and nothing they
 * can see changes, until an admin releases it. False for a bad stage or id.
 */
export async function setStage(
  viewer: Viewer,
  applicationId: string,
  stage: Stage,
): Promise<boolean> {
  requireRole(viewer, 'officer');
  if (!isId(applicationId) || !STAGES.includes(stage)) return false;

  const db = await getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ stage: portalApplication.stage })
      .from(portalApplication)
      .where(and(reviewable(viewer), eq(portalApplication.id, applicationId)))
      .for('update');
    if (!row) return false;
    if (row.stage === stage) return true;

    await tx
      .update(portalApplication)
      .set({ stage })
      .where(eq(portalApplication.id, applicationId));
    await recordEvent(tx, {
      applicationId,
      actor: viewer.email,
      type: 'stage',
      data: { from: row.stage, to: stage },
    });
    return true;
  });
}
