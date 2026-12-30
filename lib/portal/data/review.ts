import 'server-only';

import {
  and,
  asc,
  count,
  desc,
  getTableColumns,
  eq,
  ilike,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { getDb } from '../db';
import {
  portalApplication,
  portalEmail,
  portalEvent,
  portalFile,
  portalReview,
  type EmailKind,
  type EmailStatus,
} from '../db/schema';
import {
  deliverInBackground,
  isUndelivered,
  queueEmails,
  shownStatus,
  retryDelivery,
} from '../email';
import {
  REVIEW_ROUNDS,
  STAGES,
  type Answers,
  type Cycle,
  type FormSection,
  type ReviewRound,
  type Stage,
  type Viewer,
} from '../types';
import {
  ForbiddenError,
  isId,
  recordEvent,
  recordEvents,
  toFileInfo,
  type FileInfo,
} from './shared';

/**
 * For officers' pages only. Everything here holds internal stages or scores, so
 * none of it may reach an applicant's browser. Every query goes through
 * `reviewable`, so a draft or the officer's own application looks like it
 * doesn't exist.
 */

function requireRole(viewer: Viewer, role: 'officer' | 'admin'): void {
  if (role === 'admin' ? viewer.officer !== 'admin' : !viewer.officer) {
    throw new ForbiddenError();
  }
}

/** Submitted, and not the officer's own: nobody handles their own application. */
export function reviewable(viewer: Viewer) {
  return and(
    isNotNull(portalApplication.submittedAt),
    ne(portalApplication.userId, viewer.userId),
  );
}

export type RoundSummary = {
  /** Mean of the scores given, or null when there are none. */
  average: number | null;
  scores: number;
  /** Reviews with or without a score. */
  reviews: number;
  /** The viewer has a review in this round. */
  mine: boolean;
  /** The viewer's own score. Until they have one, pages hide the others'. */
  myScore: number | null;
};

export type ApplicationListItem = {
  id: string;
  name: string;
  email: string;
  submittedAt: string;
  stage: Stage;
  releasedStage: Stage | null;
  /**
   * The email about the released stage; null when that stage has none, as before
   * the first release. Anything but `sent` needs an admin's eye.
   */
  updateEmail: { id: string; status: EmailStatus } | null;
  /** The email that confirms the first submission. The same goes for it. */
  receivedEmail: { id: string; status: EmailStatus } | null;
  rounds: Record<ReviewRound, RoundSummary>;
};

export type ListFilters = {
  stage?: Stage;
  /** Matches part of a name or email. */
  search?: string;
  /** Only applications the viewer hasn't reviewed in this round. */
  unreviewedRound?: ReviewRound;
  /** Newest submission first, unless this says otherwise. */
  sort?: 'submitted' | 'name' | ReviewRound;
};

export type Review = {
  id: string;
  reviewerEmail: string;
  reviewerName: string;
  round: ReviewRound;
  score: number | null;
  notes: string;
  updatedAt: string;
};

export type ApplicationDetail = ApplicationListItem & {
  cycleId: string;
  /** What was submitted, and the questions as they were then. */
  answers: Answers;
  form: FormSection[];
  /** The submitted files, by id. */
  files: Record<string, FileInfo>;
  releasedAt: string | null;
  reviews: Review[];
  emails: {
    id: string;
    kind: EmailKind;
    status: EmailStatus;
    error: string | null;
    sentAt: string | null;
  }[];
  /** Newest first, and not every resubmission. */
  events: {
    id: string;
    actor: string;
    type: string;
    data: Record<string, unknown>;
    createdAt: string;
  }[];
};

function emptyRounds(): Record<ReviewRound, RoundSummary> {
  return Object.fromEntries(
    REVIEW_ROUNDS.map((round) => [
      round,
      { average: null, scores: 0, reviews: 0, mine: false, myScore: null },
    ]),
  ) as Record<ReviewRound, RoundSummary>;
}

/** The history shows this many entries at most. */
const MAX_EVENTS = 500;
/** And of an applicant's resubmissions, which nothing limits, only the latest. */
const MAX_RESUBMITS = 20;

/** Beside `portalEmail`, which is the one about the stage. */
const received = alias(portalEmail, 'received');

/** Joins an application to the email about the stage it shows now. */
const isAboutReleasedStage = and(
  eq(portalEmail.applicationId, portalApplication.id),
  eq(portalEmail.kind, sql`'update:' || ${portalApplication.releasedStage}`),
);

/** Everything a list row needs, for applications matching `where`. */
async function selectItems(
  viewer: Viewer,
  where: ReturnType<typeof and>,
): Promise<ApplicationListItem[]> {
  const db = await getDb();
  const rows = await db
    .select({
      id: portalApplication.id,
      name: portalApplication.applicantName,
      email: portalApplication.applicantEmail,
      submittedAt: portalApplication.submittedAt,
      stage: portalApplication.stage,
      releasedStage: portalApplication.releasedStage,
      updateEmail: { id: portalEmail.id, status: shownStatus() },
      receivedEmail: { id: received.id, status: shownStatus(received) },
    })
    .from(portalApplication)
    .leftJoin(portalEmail, isAboutReleasedStage)
    .leftJoin(
      received,
      and(
        eq(received.applicationId, portalApplication.id),
        eq(received.kind, 'received'),
      ),
    )
    .where(and(reviewable(viewer), where))
    .orderBy(desc(portalApplication.submittedAt));

  const summaries = await db
    .select({
      applicationId: portalReview.applicationId,
      round: portalReview.round,
      average: sql<number | null>`avg(${portalReview.score})::float8`,
      scores: count(portalReview.score),
      reviews: count(),
      mine: sql<boolean>`bool_or(${portalReview.reviewerEmail} = ${viewer.email})`,
      myScore: sql<
        number | null
      >`(max(${portalReview.score}) filter (where ${portalReview.reviewerEmail} = ${viewer.email}))::int`,
    })
    .from(portalReview)
    .innerJoin(
      portalApplication,
      eq(portalApplication.id, portalReview.applicationId),
    )
    .where(and(reviewable(viewer), where))
    .groupBy(portalReview.applicationId, portalReview.round);

  const roundsById = new Map<string, Record<ReviewRound, RoundSummary>>();
  for (const { applicationId, round, ...summary } of summaries) {
    const rounds = roundsById.get(applicationId) ?? emptyRounds();
    rounds[round] = summary;
    roundsById.set(applicationId, rounds);
  }

  return rows.map(({ submittedAt, ...row }) => ({
    ...row,
    // `reviewable` guarantees the date; the column type can't say so.
    submittedAt: submittedAt?.toISOString() ?? '',
    rounds: roundsById.get(row.id) ?? emptyRounds(),
  }));
}

/** Submitted applications of one cycle. */
export async function listApplications(
  viewer: Viewer,
  cycleId: string,
  filters: ListFilters = {},
): Promise<ApplicationListItem[]> {
  requireRole(viewer, 'officer');
  const { stage, search, unreviewedRound, sort = 'submitted' } = filters;
  const pattern =
    search?.trim() && `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;

  const items = await selectItems(
    viewer,
    and(
      eq(portalApplication.cycleId, cycleId),
      stage && eq(portalApplication.stage, stage),
      pattern
        ? or(
            ilike(portalApplication.applicantName, pattern),
            ilike(portalApplication.applicantEmail, pattern),
          )
        : undefined,
    ),
  );
  const shown = unreviewedRound
    ? items.filter(({ rounds }) => !rounds[unreviewedRound].mine)
    : items;

  if (sort === 'submitted') return shown;
  if (sort === 'name') {
    return shown.sort((a, b) => a.name.localeCompare(b.name));
  }
  // Highest average first; unscored ones last.
  return shown.sort(
    (a, b) => (b.rounds[sort].average ?? 0) - (a.rounds[sort].average ?? 0),
  );
}

/** One submitted application with its reviews, or null for any other id. */
export async function getApplication(
  viewer: Viewer,
  id: string,
): Promise<ApplicationDetail | null> {
  requireRole(viewer, 'officer');
  if (!isId(id)) return null;
  const db = await getDb();

  const [item] = await selectItems(viewer, eq(portalApplication.id, id));
  const [row] = await db
    .select({
      cycleId: portalApplication.cycleId,
      answers: portalApplication.submittedAnswers,
      form: portalApplication.submittedForm,
      releasedAt: portalApplication.releasedAt,
    })
    .from(portalApplication)
    .where(and(reviewable(viewer), eq(portalApplication.id, id)));
  if (!item || !row?.answers || !row.form) return null;
  const { cycleId, answers, form, releasedAt } = row;

  const selectEvents = (isWanted: ReturnType<typeof eq>, limit: number) =>
    db
      .select()
      .from(portalEvent)
      .where(and(eq(portalEvent.applicationId, id), isWanted))
      .orderBy(desc(portalEvent.createdAt))
      .limit(limit);

  const [files, reviews, emails, events, resubmits] = await Promise.all([
    db.select().from(portalFile).where(eq(portalFile.applicationId, id)),
    db
      .select()
      .from(portalReview)
      .where(eq(portalReview.applicationId, id))
      .orderBy(asc(portalReview.createdAt)),
    db
      .select({ ...getTableColumns(portalEmail), status: shownStatus() })
      .from(portalEmail)
      .where(eq(portalEmail.applicationId, id))
      .orderBy(asc(portalEmail.createdAt)),
    // Apart, so that resubmitting can't push out what officers did.
    selectEvents(ne(portalEvent.type, 'resubmit'), MAX_EVENTS),
    selectEvents(eq(portalEvent.type, 'resubmit'), MAX_RESUBMITS),
  ]);
  const history = [...events, ...resubmits].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );

  return {
    ...item,
    cycleId,
    answers,
    form,
    releasedAt: releasedAt?.toISOString() ?? null,
    // A newer upload that is only in the draft stays the applicant's business.
    files: Object.fromEntries(
      files
        .filter((file) => answers[file.questionKey] === file.id)
        .map((file) => [file.id, toFileInfo(file)]),
    ),
    reviews: reviews.map((review) => ({
      id: review.id,
      reviewerEmail: review.reviewerEmail,
      reviewerName: review.reviewerName,
      round: review.round,
      score: review.score,
      notes: review.notes,
      updatedAt: review.updatedAt.toISOString(),
    })),
    emails: emails.map(({ id: emailId, kind, status, error, sentAt }) => ({
      id: emailId,
      kind,
      status,
      error,
      sentAt: sentAt?.toISOString() ?? null,
    })),
    events: history.map(({ id: eventId, actor, type, data, createdAt }) => ({
      id: eventId,
      actor,
      type,
      data,
      createdAt: createdAt.toISOString(),
    })),
  };
}

const reviewSchema = z.object({
  applicationId: z.guid(),
  round: z.enum(REVIEW_ROUNDS),
  score: z.number().int().min(1).max(5).nullable().optional(),
  notes: z
    .string()
    .max(10_000)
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

export type OwnReview = Pick<Review, 'score' | 'notes' | 'updatedAt'>;

export type SaveReviewResult =
  | { ok: true; review: OwnReview }
  /** `missing`: no such application, or not one this officer may review. */
  | { ok: false; reason: 'invalid' | 'missing' }
  /** Another page or device saved since. Nothing was written; this is what's stored. */
  | { ok: false; reason: 'conflict'; review: OwnReview };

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
    const asOwn = (row: typeof portalReview.$inferSelect): OwnReview => ({
      score: row.score,
      notes: row.notes,
      updatedAt: row.updatedAt.toISOString(),
    });

    if (stored) {
      if (stored.editPage === edit.page) {
        if (edit.number <= (stored.editNumber ?? 0)) {
          return { ok: true, review: asOwn(stored) };
        }
      } else if (
        basedOn === null ||
        stored.updatedAt.getTime() !== Date.parse(basedOn)
      ) {
        return { ok: false, reason: 'conflict', review: asOwn(stored) };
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
    return { ok: true, review: asOwn(saved) };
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

export type ReleaseItem = {
  applicationId: string;
  /** The stage the admin saw when they chose to release it. */
  stage: Stage;
};

export type ReleaseResult = {
  released: string[];
  skipped: {
    applicationId: string;
    /** `changed`: another officer moved it since. `alreadyReleased`: nothing to do. */
    reason: 'missing' | 'changed' | 'alreadyReleased';
  }[];
};

/**
 * Shows applicants their stage and emails each of them that there is an update.
 * Admins only. An application whose stage isn't the one the admin saw is left
 * alone and returned.
 */
export async function releaseStages(
  viewer: Viewer,
  cycle: Cycle,
  items: ReleaseItem[],
): Promise<ReleaseResult> {
  requireRole(viewer, 'admin');
  const seen = new Map(
    items.map(({ applicationId, stage }) => [applicationId, stage]),
  );
  const ids = [...seen.keys()].filter(isId);
  const result: ReleaseResult = { released: [], skipped: [] };
  const emailIds: string[] = [];

  const db = await getDb();
  await db.transaction(async (tx) => {
    const rows =
      ids.length === 0
        ? []
        : await tx
            .select({
              id: portalApplication.id,
              email: portalApplication.applicantEmail,
              stage: portalApplication.stage,
              releasedStage: portalApplication.releasedStage,
            })
            .from(portalApplication)
            .where(
              and(
                reviewable(viewer),
                eq(portalApplication.cycleId, cycle.id),
                inArray(portalApplication.id, ids),
              ),
            )
            // One order for everybody, so two releases can't deadlock.
            .orderBy(asc(portalApplication.id))
            .for('update');
    const rowsById = new Map(rows.map((row) => [row.id, row]));
    const releasing: typeof rows = [];

    for (const [applicationId, stage] of seen) {
      const row = rowsById.get(applicationId.toLowerCase());
      if (!row || row.stage !== stage || row.releasedStage === stage) {
        const reason = !row
          ? 'missing'
          : row.stage !== stage
            ? 'changed'
            : 'alreadyReleased';
        result.skipped.push({ applicationId, reason });
        continue;
      }

      releasing.push(row);
      result.released.push(applicationId);
    }
    if (releasing.length === 0) return;

    // One statement each, however many there are, to hold the locks briefly.
    await tx
      .update(portalApplication)
      .set({
        // The rows are locked and `stage` is what the admin saw.
        releasedStage: sql`${portalApplication.stage}`,
        releasedAt: new Date(),
      })
      .where(
        inArray(
          portalApplication.id,
          releasing.map(({ id }) => id),
        ),
      );
    await recordEvents(
      tx,
      releasing.map((row) => ({
        applicationId: row.id,
        actor: viewer.email,
        type: 'release',
        data: { from: row.releasedStage, to: row.stage },
      })),
    );
    emailIds.push(
      ...(await queueEmails(
        tx,
        releasing.map((row) => ({
          applicationId: row.id,
          kind: `update:${row.stage}` as const,
          to: row.email,
        })),
        { sendAgain: true },
      )),
    );
  });

  await deliverInBackground(emailIds, cycle);
  return result;
}

/**
 * Sends every confirmation, and every email about a currently released stage,
 * that didn't go out: never attempted, failed or skipped. An `unknown` one, or
 * one cut off mid-send, may have arrived, so it is left for retryEmail. Two
 * admins at once are safe: whoever claims a row first sends it, and the other
 * finds it taken.
 */
export async function resendUndelivered(
  viewer: Viewer,
  cycle: Cycle,
): Promise<{ requeued: number }> {
  requireRole(viewer, 'admin');
  const db = await getDb();
  const ids = await db.transaction(async (tx) => {
    const current = tx
      .select({ id: portalEmail.id })
      .from(portalEmail)
      .innerJoin(
        portalApplication,
        eq(portalApplication.id, portalEmail.applicationId),
      )
      .where(
        and(
          reviewable(viewer),
          eq(portalApplication.cycleId, cycle.id),
          or(isAboutReleasedStage, eq(portalEmail.kind, 'received')),
        ),
      );
    const rows = await tx
      .update(portalEmail)
      .set({ status: 'queued', error: null, queuedAt: new Date() })
      .where(and(isUndelivered(), inArray(portalEmail.id, current)))
      .returning({ id: portalEmail.id });
    if (rows.length > 0) {
      await recordEvent(tx, {
        actor: viewer.email,
        type: 'emailResend',
        data: { cycleId: cycle.id, emails: rows.length },
      });
    }
    return rows.map(({ id }) => id);
  });

  await deliverInBackground(ids, cycle);
  return { requeued: ids.length };
}

/**
 * Sends one email again, for an admin who saw that it failed. Null when it was
 * sent, is being sent, or isn't in this cycle. An `unknown` one may arrive
 * twice. `queued` means the mail service asked to wait: try again later.
 */
export async function retryEmail(
  viewer: Viewer,
  cycle: Cycle,
  emailId: string,
): Promise<EmailStatus | null> {
  requireRole(viewer, 'admin');
  if (!isId(emailId)) return null;

  const db = await getDb();
  const [email] = await db
    .select({
      applicationId: portalEmail.applicationId,
      kind: portalEmail.kind,
    })
    .from(portalEmail)
    .innerJoin(
      portalApplication,
      eq(portalApplication.id, portalEmail.applicationId),
    )
    .where(
      and(
        reviewable(viewer),
        eq(portalEmail.id, emailId),
        eq(portalApplication.cycleId, cycle.id),
      ),
    );
  if (!email) return null;

  const status = await retryDelivery(emailId, cycle);
  if (status) {
    await db.transaction((tx) =>
      recordEvent(tx, {
        applicationId: email.applicationId,
        actor: viewer.email,
        type: 'emailRetry',
        data: { kind: email.kind, status },
      }),
    );
  }
  return status;
}
