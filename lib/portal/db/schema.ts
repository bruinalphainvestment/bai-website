import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

import {
  REVIEW_ROUNDS,
  STAGES,
  type Answers,
  type FormSection,
  type OfficerRole,
  type ReviewRound,
  type Stage,
} from '../types';

/** `column in ('a', 'b')`, as literals: a check constraint can't take parameters. */
function oneOf(column: AnyPgColumn, values: readonly string[]) {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`);
  return sql`${column} in (${sql.raw(list.join(', '))})`;
}

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at('created_at').notNull().defaultNow();
const updatedAt = () =>
  at('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ─── Sign-in (better-auth). The property names are its field names. ──────────

export const user = pgTable('portal_user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  'portal_session',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    expiresAt: at('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('portal_session_user_idx').on(t.userId)],
);

export const account = pgTable(
  'portal_account',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    /** better-auth needs the token columns to exist; auth.ts keeps them empty. */
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: at('access_token_expires_at'),
    refreshTokenExpiresAt: at('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('portal_account_user_idx').on(t.userId),
    unique('portal_account_provider_unique').on(t.providerId, t.accountId),
  ],
);

export const verification = pgTable(
  'portal_verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: at('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('portal_verification_identifier_idx').on(t.identifier)],
);

/** What better-auth's adapter is given. */
export const authSchema = { user, session, account, verification };

// ─── Applications ────────────────────────────────────────────────────────────

export const portalOfficer = pgTable(
  'portal_officer',
  {
    email: text('email').primaryKey(),
    role: text('role').$type<OfficerRole>().notNull(),
    name: text('name'),
    addedBy: text('added_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check('portal_officer_role_check', oneOf(t.role, ['admin', 'reviewer'])),
    check('portal_officer_email_check', sql`${t.email} = lower(${t.email})`),
  ],
);

export const portalApplication = pgTable(
  'portal_application',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Sanity id of the cycle. */
    cycleId: text('cycle_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    applicantName: text('applicant_name').notNull(),
    applicantEmail: text('applicant_email').notNull(),
    /** The live draft. Officers never see it. */
    answers: jsonb('answers').$type<Answers>().notNull().default({}),
    submittedAnswers: jsonb('submitted_answers').$type<Answers>(),
    /** The questions as they were when the answers were submitted. */
    submittedForm: jsonb('submitted_form').$type<FormSection[]>(),
    submittedAt: at('submitted_at'),
    /** Internal. Applicants see `releasedStage` only. */
    stage: text('stage').$type<Stage>().notNull().default('applied'),
    releasedStage: text('released_stage').$type<Stage>(),
    releasedAt: at('released_at'),
    /** Counts the applicant's own saves. Officer actions must not touch it or `savedAt`. */
    version: integer('version').notNull().default(0),
    savedAt: at('saved_at').notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('portal_application_cycle_user_unique').on(t.cycleId, t.userId),
    index('portal_application_user_idx').on(t.userId),
    check('portal_application_stage_check', oneOf(t.stage, STAGES)),
    check(
      'portal_application_released_stage_check',
      oneOf(t.releasedStage, STAGES),
    ),
    check(
      'portal_application_submitted_check',
      sql`(${t.submittedAt} is null) = (${t.submittedAnswers} is null) and (${t.submittedAt} is null) = (${t.submittedForm} is null)`,
    ),
  ],
);

export const portalFile = pgTable(
  'portal_file',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => user.id),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => portalApplication.id),
    questionKey: text('question_key').notNull(),
    pathname: text('pathname').notNull().unique(),
    filename: text('filename').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('portal_file_owner_idx').on(t.ownerUserId),
    index('portal_file_application_idx').on(t.applicationId),
  ],
);

/**
 * One row each time a file goes to or comes from the store, for the limits in
 * data/usage.ts. When a person is deleted theirs stay without the name, because
 * the store counted them too.
 */
export const portalTransfer = pgTable(
  'portal_transfer',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<'upload' | 'download'>().notNull(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    size: integer('size').notNull(),
    /**
     * Of an upload, for as long as the file may be in the store. It is the only
     * trace of one that got no `portal_file` row, or has lost it.
     */
    pathname: text('pathname'),
    createdAt: createdAt(),
  },
  (t) => [
    index('portal_transfer_created_idx').on(t.createdAt),
    check('portal_transfer_kind_check', oneOf(t.kind, ['upload', 'download'])),
  ],
);

export const portalReview = pgTable(
  'portal_review',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => portalApplication.id),
    reviewerEmail: text('reviewer_email').notNull(),
    reviewerName: text('reviewer_name').notNull(),
    round: text('round').$type<ReviewRound>().notNull(),
    score: smallint('score'),
    notes: text('notes').notNull().default(''),
    /** The open page that wrote last and its running number; see saveReview. */
    editPage: text('edit_page'),
    editNumber: integer('edit_number'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('portal_review_reviewer_round_unique').on(
      t.applicationId,
      t.reviewerEmail,
      t.round,
    ),
    check('portal_review_round_check', oneOf(t.round, REVIEW_ROUNDS)),
    check('portal_review_score_check', sql`${t.score} between 1 and 5`),
  ],
);

/** Who did what. Holds no answers and no notes. */
export const portalEvent = pgTable(
  'portal_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Null for changes that aren't about one application, such as adding an officer. */
    applicationId: uuid('application_id').references(
      () => portalApplication.id,
    ),
    /** Email of the person who acted. */
    actor: text('actor').notNull(),
    type: text('type').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('portal_event_application_idx').on(t.applicationId, t.createdAt),
  ],
);

/**
 * `queued`: recorded, no attempt made. `sending`: an attempt has started.
 * `unknown`: the attempt had no usable answer, so it may have been delivered.
 * `skipped`: email isn't configured.
 */
export const EMAIL_STATUSES = [
  'queued',
  'sending',
  'sent',
  'failed',
  'unknown',
  'skipped',
] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];
export type EmailKind = 'received' | `update:${Stage}`;

export const portalEmail = pgTable(
  'portal_email',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => portalApplication.id),
    kind: text('kind').$type<EmailKind>().notNull(),
    to: text('to').notNull(),
    status: text('status').$type<EmailStatus>().notNull().default('queued'),
    /** A code from the mail service, never message content. */
    error: text('error'),
    /** When it last joined the queue. One that waits for long has been missed. */
    queuedAt: at('queued_at').notNull().defaultNow(),
    attemptedAt: at('attempted_at'),
    sentAt: at('sent_at'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('portal_email_application_kind_unique').on(t.applicationId, t.kind),
    check('portal_email_status_check', oneOf(t.status, EMAIL_STATUSES)),
    check(
      'portal_email_kind_check',
      oneOf(t.kind, ['received', ...STAGES.map((stage) => `update:${stage}`)]),
    ),
  ],
);
