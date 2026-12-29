import 'server-only';

import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
} from 'drizzle-orm';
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
import { deliverInBackground, queueEmail, retryDelivery } from '../email';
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
  toFileInfo,
  type FileInfo,
} from './shared';

/**
 * For officers' pages only. Everything here holds internal stages or scores, so
 * none of it may reach an applicant's browser. Drafts are invisible: every
 * query asks for a submission.
 */

function requireRole(viewer: Viewer, role: 'officer' | 'admin'): void {
  if (role === 'admin' ? viewer.officer !== 'admin' : !viewer.officer) {
    throw new ForbiddenError();
  }
}

const isSubmitted = isNotNull(portalApplication.submittedAt);

export type RoundSummary = {
  /** Mean of the scores given, or null when there are none. */
  average: number | null;
  scores: number;
  /** Reviews with or without a score. */
  reviews: number;
  /** The viewer has a review in this round. */
  mine: boolean;
};

export type ApplicationListItem = {
  id: string;
  name: string;
  email: string;
  submittedAt: string;
  stage: Stage;
  releasedStage: Stage | null;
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
  /** Newest first. */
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
      { average: null, scores: 0, reviews: 0, mine: false },
    ]),
  ) as Record<ReviewRound, RoundSummary>;
}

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
    })
    .from(portalApplication)
    .where(and(isSubmitted, where))
    .orderBy(desc(portalApplication.submittedAt));

  const summaries = await db
    .select({
      applicationId: portalReview.applicationId,
      round: portalReview.round,
      average: sql<number | null>`avg(${portalReview.score})::float8`,
      scores: count(portalReview.score),
      reviews: count(),
      mine: sql<boolean>`bool_or(${portalReview.reviewerEmail} = ${viewer.email})`,
    })
    .from(portalReview)
    .innerJoin(
      portalApplication,
      eq(portalApplication.id, portalReview.applicationId),
    )
    .where(and(isSubmitted, where))
    .groupBy(portalReview.applicationId, portalReview.round);

  const roundsById = new Map<string, Record<ReviewRound, RoundSummary>>();
  for (const { applicationId, round, ...summary } of summaries) {
    const rounds = roundsById.get(applicationId) ?? emptyRounds();
    rounds[round] = summary;
    roundsById.set(applicationId, rounds);
  }

  return rows.map(({ submittedAt, ...row }) => ({
    ...row,
    // `isSubmitted` guarantees the date; the column type can't say so.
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
    .where(and(isSubmitted, eq(portalApplication.id, id)));
  if (!item || !row?.answers || !row.form) return null;
  const { cycleId, answers, form, releasedAt } = row;

  const [files, reviews, emails, events] = await Promise.all([
    db.select().from(portalFile).where(eq(portalFile.applicationId, id)),
    db
      .select()
      .from(portalReview)
      .where(eq(portalReview.applicationId, id))
      .orderBy(asc(portalReview.createdAt)),
    db
      .select()
      .from(portalEmail)
      .where(eq(portalEmail.applicationId, id))
      .orderBy(asc(portalEmail.createdAt)),
    db
      .select()
      .from(portalEvent)
      .where(eq(portalEvent.applicationId, id))
      .orderBy(desc(portalEvent.createdAt)),
  ]);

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
    events: events.map(({ id: eventId, actor, type, data, createdAt }) => ({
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
  score: z.number().int().min(1).max(5).nullable(),
  notes: z
    .string()
    .max(10_000)
    // Postgres text can't hold a NUL.
    .transform((notes) => notes.replaceAll('\0', '').trim()),
});
export type ReviewInput = z.input<typeof reviewSchema>;

/** Adds or replaces the viewer's own review for one round. False for a bad input or id. */
export async function saveReview(
  viewer: Viewer,
  input: ReviewInput,
): Promise<boolean> {
  requireRole(viewer, 'officer');
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return false;
  const { applicationId, round, score, notes } = parsed.data;

  const db = await getDb();
  return db.transaction(async (tx) => {
    const [application] = await tx
      .select({ id: portalApplication.id })
      .from(portalApplication)
      .where(and(isSubmitted, eq(portalApplication.id, applicationId)));
    if (!application) return false;

    const review = { score, notes, reviewerName: viewer.name };
    await tx
      .insert(portalReview)
      .values({ applicationId, round, reviewerEmail: viewer.email, ...review })
      .onConflictDoUpdate({
        target: [
          portalReview.applicationId,
          portalReview.reviewerEmail,
          portalReview.round,
        ],
        set: { ...review, updatedAt: new Date() },
      });
    await recordEvent(tx, {
      applicationId,
      actor: viewer.email,
      type: 'review',
      data: { round, score },
    });
    return true;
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
      .where(and(isSubmitted, eq(portalApplication.id, applicationId)))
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
                isSubmitted,
                eq(portalApplication.cycleId, cycle.id),
                inArray(portalApplication.id, ids),
              ),
            )
            // One order for everybody, so two releases can't deadlock.
            .orderBy(asc(portalApplication.id))
            .for('update');
    const rowsById = new Map(rows.map((row) => [row.id, row]));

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

      await tx
        .update(portalApplication)
        .set({ releasedStage: stage, releasedAt: new Date() })
        .where(eq(portalApplication.id, row.id));
      await recordEvent(tx, {
        applicationId: row.id,
        actor: viewer.email,
        type: 'release',
        data: { from: row.releasedStage, to: stage },
      });
      emailIds.push(
        await queueEmail(tx, {
          applicationId: row.id,
          kind: `update:${stage}`,
          to: row.email,
        }),
      );
      result.released.push(applicationId);
    }
  });

  await deliverInBackground(emailIds, cycle);
  return result;
}

/**
 * Sends one email again, for an admin who saw that it failed. Null when it was
 * sent, is being sent, or isn't in this cycle. An `unknown` one may arrive twice.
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
      and(eq(portalEmail.id, emailId), eq(portalApplication.cycleId, cycle.id)),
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
