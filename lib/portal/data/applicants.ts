import 'server-only';

import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  ne,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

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
import { shownStatus } from '../email';
import { factsOf, type Fact } from '../form/facts';
import { recordOf } from '../record';
import {
  REVIEW_ROUNDS,
  type Answers,
  type FormSection,
  type ReviewRound,
  type Stage,
  type Viewer,
} from '../types';
import { isId, requireRole, toFileInfo, type FileInfo } from './shared';

/**
 * What officers read. Everything here holds internal stages or scores, so none
 * of it may reach an applicant's browser. Every query, also the ones that write
 * in `review.ts` and `release.ts`, goes through `reviewable`, so a draft or the
 * officer's own application looks like it doesn't exist.
 */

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

/** The history shows this many entries at most. */
const MAX_EVENTS = 500;
/** And of an applicant's resubmissions, which nothing limits, only the latest. */
const MAX_RESUBMITS = 20;

/** Beside `portalEmail`, which is the one about the stage. */
const received = alias(portalEmail, 'received');

/** Joins an application to the email about the stage it shows now. */
export const isAboutReleasedStage = and(
  eq(portalEmail.applicationId, portalApplication.id),
  eq(portalEmail.kind, sql`'update:' || ${portalApplication.releasedStage}`),
);

function emptyRounds(): Record<ReviewRound, RoundSummary> {
  return recordOf(REVIEW_ROUNDS, () => ({
    average: null,
    scores: 0,
    myScore: null,
  }));
}

/** Everything a list row needs, for applications matching `where`. Newest first. */
async function selectItems(
  viewer: Viewer,
  where: ReturnType<typeof eq>,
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

/** Submitted applications of one cycle, newest submission first. */
export async function listApplications(
  viewer: Viewer,
  cycleId: string,
): Promise<ApplicationListItem[]> {
  requireRole(viewer, 'officer');
  return selectItems(viewer, eq(portalApplication.cycleId, cycleId));
}

/**
 * By application id: the submitted answers to the questions that `sections` mark
 * for the list. No other answer leaves the database.
 */
export async function listFacts(
  viewer: Viewer,
  cycleId: string,
  sections: FormSection[],
): Promise<Map<string, Fact[]>> {
  requireRole(viewer, 'officer');
  const keys = sections
    .flatMap(({ questions }) => questions)
    .flatMap(({ key, showInList }) => (showInList ? [key] : []));
  if (keys.length === 0) return new Map();

  const db = await getDb();
  const rows = await db
    .select({
      id: portalApplication.id,
      answers: sql<Answers | null>`(
        select jsonb_object_agg(answer.key, answer.value)
        from jsonb_each(${portalApplication.submittedAnswers}) as answer
        where ${inArray(sql`answer.key`, keys)}
      )`,
    })
    .from(portalApplication)
    .where(and(reviewable(viewer), eq(portalApplication.cycleId, cycleId)));
  return new Map(
    rows.map(({ id, answers }) => [id, factsOf(sections, answers ?? {})]),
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
