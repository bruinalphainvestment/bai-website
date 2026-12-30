/**
 * Shared contract for the applicant portal (apply.bruinalphainvestment.com).
 *
 * The form's QUESTIONS come from Sanity, which is a public dataset. Everything
 * about APPLICANTS (answers, files, scores, stages, officer emails) lives in
 * Postgres and private Blob storage, and must never be written to Sanity.
 */

export const QUESTION_TYPES = [
  'shortText',
  'longText',
  'email',
  'phone',
  'url',
  'number',
  'singleChoice',
  'dropdown',
  'multiChoice',
  'ranking',
  'scale',
  'file',
  'confirm',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export type Question = {
  /** Sanity `_key`. Stable across edits, and the key used in `Answers`. */
  key: string;
  type: QuestionType;
  label: string;
  help: string | null;
  placeholder: string | null;
  required: boolean;
  /** singleChoice, dropdown, multiChoice and ranking only; empty otherwise. */
  options: string[];
  /** Adds an "Other" choice with a text box (choice types only). */
  allowOther: boolean;
  /** multiChoice only. */
  maxChoices: number | null;
  /** shortText and longText only. */
  minWords: number | null;
  maxWords: number | null;
  /** scale only: whole numbers, both ends included. */
  scale: {
    min: number;
    max: number;
    minLabel: string | null;
    maxLabel: string | null;
  } | null;
  /** Officers see the answer beside the name. Nothing changes for applicants. */
  showInList?: true;
};

export type FormSection = {
  key: string;
  title: string;
  description: string | null;
  questions: Question[];
};

/** What an applicant can be shown. Order is the order of the process. */
export const STAGES = [
  'applied',
  'coffeeChat',
  'finalRound',
  'accepted',
  'waitlisted',
  'rejected',
] as const;
export type Stage = (typeof STAGES)[number];

export type StageCopy = {
  label: string;
  heading: string;
  body: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

export type EmailCopy = { subject: string; body: string };

export type Cycle = {
  /** Sanity document id, without any `drafts.` prefix. */
  id: string;
  title: string;
  /** ISO timestamps. A null `opensAt` means the cycle is not open. */
  opensAt: string | null;
  closesAt: string | null;
  intro: string | null;
  sections: FormSection[];
  confirmation: { heading: string; body: string };
  stages: Record<Stage, StageCopy>;
  /** Sent as plain copy; {{name}} and {{cycle}} are filled in. `update` never reveals the outcome. */
  emails: { received: EmailCopy; update: EmailCopy };
};

export type CycleState = 'upcoming' | 'open' | 'closed';

/**
 * By type: multiChoice is the chosen options; ranking is EVERY option, best
 * first; scale and number are the number as a string; confirm is a boolean;
 * file is the id of a row in `portal_file`; the rest are strings.
 */
export type AnswerValue = string | string[] | boolean;
export type Answers = Record<string, AnswerValue>;

/** Question key to a message the applicant can act on. */
export type FieldErrors = Record<string, string>;

export type OfficerRole = 'admin' | 'reviewer';
export type Viewer = {
  userId: string;
  /** Verified by Google, lowercased. */
  email: string;
  name: string;
  image: string | null;
  officer: OfficerRole | null;
};

export const REVIEW_ROUNDS = [
  'application',
  'coffeeChat',
  'finalRound',
] as const;
export type ReviewRound = (typeof REVIEW_ROUNDS)[number];

/** Characters in an officer's notes on one round. */
export const MAX_NOTES = 10_000;

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const UPLOAD_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;
