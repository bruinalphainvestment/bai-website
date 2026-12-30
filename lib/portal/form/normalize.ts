/**
 * Turns what Sanity returns into the shapes in `../types`. Input is `unknown`
 * on purpose: a half-finished document must never crash the portal.
 */
import { recordOf } from '../record';
import {
  QUESTION_TYPES,
  STAGES,
  type Cycle,
  type EmailCopy,
  type FormSection,
  type Question,
  type QuestionType,
  type StageCopy,
} from '../types';
import {
  DEFAULT_CONFIRMATION,
  DEFAULT_EMAILS,
  DEFAULT_LANDING,
  DEFAULT_STAGES,
  type Landing,
} from './defaults';
import {
  DEFAULT_SCALE,
  TYPES_WITH_OPTIONS,
  TYPES_WITH_OTHER,
  TYPES_WITH_PLACEHOLDER,
  TYPES_WITH_WORD_LIMITS,
} from './question-types';
import { parseWebUrl } from './web-url';

type Raw = Record<string, unknown>;

function record(value: unknown): Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Trimmed text, or null when there is none. */
function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : null;
}

function isQuestionType(value: unknown): value is QuestionType {
  return QUESTION_TYPES.includes(value as QuestionType);
}

function normalizeOptions(value: unknown): string[] {
  const options = list(value)
    .map(text)
    .filter((option) => option !== null);
  return [...new Set(options)];
}

function normalizeScale(value: unknown): Question['scale'] {
  const raw = record(value);
  const min = raw.min ?? DEFAULT_SCALE.min;
  const max = raw.max ?? DEFAULT_SCALE.max;
  if (!Number.isInteger(min) || !Number.isInteger(max)) return null;
  if ((min as number) >= (max as number)) return null;
  return {
    min: min as number,
    max: max as number,
    minLabel: text(raw.minLabel),
    maxLabel: text(raw.maxLabel),
  };
}

/** Null when an applicant could not answer the question as it stands. */
function normalizeQuestion(value: unknown): Question | null {
  const raw = record(value);
  const key = text(raw._key);
  const label = text(raw.label);
  const type = raw.type;
  if (!key || !label || !isQuestionType(type)) return null;

  const options = TYPES_WITH_OPTIONS.includes(type)
    ? normalizeOptions(raw.options)
    : [];
  if (TYPES_WITH_OPTIONS.includes(type) && options.length === 0) return null;

  const scale = type === 'scale' ? normalizeScale(raw.scale) : null;
  if (type === 'scale' && !scale) return null;

  const hasWordLimits = TYPES_WITH_WORD_LIMITS.includes(type);
  const maxWords = hasWordLimits ? positiveInteger(raw.maxWords) : null;
  let minWords = hasWordLimits ? positiveInteger(raw.minWords) : null;
  // No answer could meet both, so keep only the upper limit.
  if (minWords !== null && maxWords !== null && minWords > maxWords) {
    minWords = null;
  }

  return {
    key,
    type,
    label,
    help: text(raw.help),
    placeholder: TYPES_WITH_PLACEHOLDER.includes(type)
      ? text(raw.placeholder)
      : null,
    required: raw.required === true,
    options,
    allowOther: TYPES_WITH_OTHER.includes(type) && raw.allowOther === true,
    maxChoices: type === 'multiChoice' ? positiveInteger(raw.maxChoices) : null,
    minWords,
    maxWords,
    scale,
    ...(raw.showInList === true ? { showInList: true as const } : {}),
  };
}

/** Drops sections left with no questions. Question keys are unique in a form. */
function normalizeSections(value: unknown): FormSection[] {
  const seen = new Set<string>();
  const sections: FormSection[] = [];

  list(value).forEach((item, index) => {
    const raw = record(item);
    const questions: Question[] = [];
    for (const rawQuestion of list(raw.questions)) {
      const question = normalizeQuestion(rawQuestion);
      if (!question || seen.has(question.key)) continue;
      seen.add(question.key);
      questions.push(question);
    }
    if (questions.length === 0) return;
    sections.push({
      key: text(raw._key) ?? `section-${index + 1}`,
      title: text(raw.title) ?? `Part ${index + 1}`,
      description: text(raw.description),
      questions,
    });
  });

  return sections;
}

function normalizeStage(value: unknown, fallback: StageCopy): StageCopy {
  const raw = record(value);
  const ctaLabel = text(raw.ctaLabel);
  const ctaUrl = parseWebUrl(text(raw.ctaUrl) ?? '');
  const hasCta = ctaLabel !== null && ctaUrl !== null;
  return {
    label: text(raw.label) ?? fallback.label,
    heading: text(raw.heading) ?? fallback.heading,
    body: text(raw.body) ?? fallback.body,
    ctaLabel: hasCta ? ctaLabel : null,
    ctaUrl: hasCta ? ctaUrl : null,
  };
}

function normalizeEmail(value: unknown, fallback: EmailCopy): EmailCopy {
  const raw = record(value);
  return {
    subject: text(raw.subject) ?? fallback.subject,
    body: text(raw.body) ?? fallback.body,
  };
}

/** Null only when there is no cycle document. */
export function normalizeCycle(value: unknown): Cycle | null {
  const raw = record(value);
  const id = text(raw._id);
  if (!id) return null;

  const confirmation = record(raw.confirmation);
  const stages = record(raw.stages);
  const emails = record(raw.emails);

  return {
    id: id.replace(/^drafts\./, ''),
    title: text(raw.title) ?? 'Current',
    opensAt: text(raw.opensAt),
    closesAt: text(raw.closesAt),
    intro: text(raw.intro),
    sections: normalizeSections(raw.sections),
    confirmation: {
      heading: text(confirmation.heading) ?? DEFAULT_CONFIRMATION.heading,
      body: text(confirmation.body) ?? DEFAULT_CONFIRMATION.body,
    },
    stages: recordOf(STAGES, (stage) =>
      normalizeStage(stages[stage], DEFAULT_STAGES[stage]),
    ),
    emails: {
      received: normalizeEmail(emails.received, DEFAULT_EMAILS.received),
      update: normalizeEmail(emails.update, DEFAULT_EMAILS.update),
    },
  };
}

/**
 * Before the document exists, everything is default. Once it does, an optional
 * field an officer cleared stays empty.
 */
export function normalizeLanding(value: unknown): Landing {
  if (value === null || value === undefined) return DEFAULT_LANDING;
  const raw = record(value);

  const steps = list(raw.steps).flatMap((item, index) => {
    const step = record(item);
    const title = text(step.title);
    if (!title) return [];
    const key = text(step._key) ?? `step-${index + 1}`;
    return [{ key, title, body: text(step.body) }];
  });

  return {
    heading: text(raw.heading) ?? DEFAULT_LANDING.heading,
    subheading: text(raw.subheading),
    steps,
    signInHelp: text(raw.signInHelp),
    upcomingMessage:
      text(raw.upcomingMessage) ?? DEFAULT_LANDING.upcomingMessage,
    closedMessage: text(raw.closedMessage) ?? DEFAULT_LANDING.closedMessage,
    contactEmail: text(raw.contactEmail) ?? DEFAULT_LANDING.contactEmail,
  };
}
