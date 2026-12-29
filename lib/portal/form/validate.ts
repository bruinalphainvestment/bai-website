/**
 * Checks answers against a form. Pure, and run in both the browser and the
 * server: the browser's copy is for quick feedback, the server's decides.
 *
 * It cannot know who owns an uploaded file. The server must check that.
 */
import type {
  Answers,
  AnswerValue,
  FieldErrors,
  FormSection,
  Question,
} from '../types';
import { OTHER_PREFIX } from './question-types';
import { parseWebUrl } from './web-url';

export type ValidationMode = 'draft' | 'submit';

export const MAX_TEXT_LENGTH = 20_000;

/**
 * A cleaned value (undefined to leave it out) and what is wrong with it.
 * `capError` counts in every mode, `error` only when submitting.
 */
type Checked = { value?: AnswerValue; error?: string; capError?: string };

/** Whitespace and invisible format characters, such as a zero-width space. */
const INVISIBLE = /[\s\p{Cf}]/gu;

function isBlank(text: string): boolean {
  return text.replace(INVISIBLE, '') === '';
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => !isBlank(word)).length;
}

function words(count: number): string {
  return count === 1 ? '1 word' : `${count} words`;
}

/** Postgres refuses NUL and half of a surrogate pair inside JSON. */
function storable(text: string): string {
  return text.replaceAll('\0', '').replace(/\p{Surrogate}/gu, '\uFFFD');
}

/** Too-long text is cut, so `value` is always safe to store. */
function capText(input: string): { value: string; capError?: string } {
  if (input.length <= MAX_TEXT_LENGTH) return { value: storable(input) };
  return {
    value: storable(input.slice(0, MAX_TEXT_LENGTH)),
    capError: `Shorten this to ${MAX_TEXT_LENGTH.toLocaleString('en-US')} characters or fewer.`,
  };
}

const REQUIRED_MESSAGE: Record<Question['type'], string> = {
  shortText: 'Answer this question.',
  longText: 'Answer this question.',
  email: 'Enter your email address.',
  phone: 'Enter your phone number.',
  url: 'Enter a link.',
  number: 'Enter a number.',
  singleChoice: 'Choose an option.',
  dropdown: 'Choose an option.',
  multiChoice: 'Choose at least one option.',
  ranking: 'Rank every choice.',
  scale: 'Choose a number.',
  file: 'Upload a file.',
  confirm: 'Check this box to continue.',
};

const STALE_CHOICE = 'That choice is no longer available. Choose again.';

function isEmail(text: string): boolean {
  return (
    text.length <= 254 &&
    !text.includes('..') &&
    /^[^\s@<>()[\]\\,;:"]+@([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i.test(
      text,
    )
  );
}

function isPhone(text: string): boolean {
  const digits = text.replace(/\D/g, '').length;
  return /^\+?[\d\s().-]+$/.test(text) && digits >= 10 && digits <= 15;
}

function wordLimitError(question: Question, text: string): string | undefined {
  const { minWords, maxWords } = question;
  const count = countWords(text);
  if (minWords !== null && count < minWords) {
    return `Write at least ${words(minWords)}. You have ${count}.`;
  }
  if (maxWords !== null && count > maxWords) {
    return `Cut this to ${words(maxWords)} or fewer. You have ${count}.`;
  }
  return undefined;
}

/**
 * Pasted text can carry invisible characters and typographic dashes that look
 * right and fail the format rules.
 */
function plainText(type: Question['type'], text: string): string {
  switch (type) {
    case 'phone':
    case 'number':
      return text
        .replace(/\p{Cf}/gu, '')
        .replace(/[\p{Pd}\u2212]/gu, '-')
        .trim();
    case 'email':
    case 'url':
      return text.replace(/\p{Cf}/gu, '').trim();
    default:
      return text;
  }
}

/** The format rules for a text answer that is not blank. */
function checkFormat(question: Question, text: string): Checked {
  switch (question.type) {
    case 'email':
      return isEmail(text)
        ? { value: text }
        : {
            value: text,
            error: 'Enter a full email address, like name@g.ucla.edu.',
          };
    case 'phone':
      return isPhone(text)
        ? { value: text }
        : {
            value: text,
            error: 'Enter a phone number with area code, like 310-555-0123.',
          };
    case 'url': {
      const url = parseWebUrl(text);
      return url
        ? { value: url }
        : {
            value: text,
            error: 'Enter a full link, like https://linkedin.com/in/yourname.',
          };
    }
    case 'number':
      return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(text)
        ? { value: text }
        : { value: text, error: 'Enter a number using digits only, like 3.8.' };
    default:
      return { value: text, error: wordLimitError(question, text) };
  }
}

function checkText(
  question: Question,
  input: string,
  mode: ValidationMode,
): Checked {
  const capped = capText(input);
  if (mode === 'draft' || capped.capError) return capped;
  const text = capped.value.trim();
  return isBlank(text)
    ? {}
    : checkFormat(question, plainText(question.type, text));
}

function isOther(question: Question, choice: string): boolean {
  return (
    question.allowOther &&
    !question.options.includes(choice) &&
    choice.startsWith(OTHER_PREFIX.trimEnd())
  );
}

/** One choice. An option that was removed from the form has no value. */
function checkChoice(
  question: Question,
  choice: string,
  mode: ValidationMode,
): Checked {
  if (question.options.includes(choice)) return { value: choice };
  if (!isOther(question, choice)) return { error: STALE_CHOICE };

  const capped = capText(choice);
  if (mode === 'draft' || capped.capError) return capped;
  const typed = capped.value.slice(OTHER_PREFIX.trimEnd().length).trim();
  if (isBlank(typed)) {
    return { value: OTHER_PREFIX, error: 'Fill in your answer for "Other".' };
  }
  return { value: OTHER_PREFIX + typed };
}

function checkMultiChoice(
  question: Question,
  input: unknown[],
  mode: ValidationMode,
): Checked {
  const chosen: string[] = [];
  let error: string | undefined;
  let capError: string | undefined;
  let hasOther = false;

  for (const item of new Set(input)) {
    if (typeof item !== 'string') continue;
    // The form has a single "Other" box, so a second one is not a real answer.
    if (isOther(question, item)) {
      if (hasOther) continue;
      hasOther = true;
    }
    const checked = checkChoice(question, item, mode);
    error ??= checked.error;
    capError ??= checked.capError;
    if (typeof checked.value === 'string') chosen.push(checked.value);
  }

  const { maxChoices } = question;
  if (maxChoices !== null && chosen.length > maxChoices) {
    error ??= `Choose no more than ${maxChoices}.`;
  }
  return { value: chosen, error, capError };
}

function checkRanking(question: Question, input: unknown[]): Checked {
  const ranked = [...new Set(input)].filter(
    (item): item is string =>
      typeof item === 'string' && question.options.includes(item),
  );
  const complete =
    ranked.length === question.options.length && ranked.length === input.length;
  return {
    value: ranked,
    error:
      complete || input.length === 0
        ? undefined
        : `Rank all ${question.options.length} choices.`,
  };
}

function checkScale(question: Question, input: string): Checked {
  if (isBlank(input)) return { value: '' };
  const { min, max } = question.scale ?? { min: 0, max: -1 };
  const text = input.trim();
  const number = Number(text);
  return /^-?\d+$/.test(text) && number >= min && number <= max
    ? { value: String(number) }
    : { error: `Choose a number from ${min} to ${max}.` };
}

/** Undefined when the value has the wrong type for the question. */
function checkValue(
  question: Question,
  input: unknown,
  mode: ValidationMode,
): Checked | undefined {
  switch (question.type) {
    case 'confirm':
      return typeof input === 'boolean' ? { value: input } : undefined;
    case 'multiChoice':
      return Array.isArray(input)
        ? checkMultiChoice(question, input, mode)
        : undefined;
    case 'ranking':
      return Array.isArray(input) ? checkRanking(question, input) : undefined;
    default:
      break;
  }

  if (typeof input !== 'string') return undefined;
  switch (question.type) {
    case 'singleChoice':
    case 'dropdown':
      return isBlank(input)
        ? { value: '' }
        : checkChoice(question, input, mode);
    case 'scale':
      return checkScale(question, input);
    default:
      return checkText(question, input, mode);
  }
}

function isEmptyAnswer(value: AnswerValue | undefined): boolean {
  return (
    value === undefined ||
    value === false ||
    (typeof value !== 'boolean' && value.length === 0)
  );
}

/**
 * Returns the answers that belong to this form, cleaned, and what is wrong.
 *
 * - Keys the form does not have, and values of the wrong type, are left out.
 *   So are choices that no longer exist.
 * - `draft` reports only text over the hard cap. Unfinished answers are kept
 *   as typed, including empty ones, so clearing a field saves.
 * - `submit` enforces every rule, trims text and leaves empty answers out.
 *   Store its answers only when there are no errors.
 *
 * A form must start from the `draft` answers, not the stored ones: `submit`
 * refuses a choice that was removed since, and the page has no way to untick it.
 */
export function validateAnswers(
  sections: FormSection[],
  answers: unknown,
  mode: ValidationMode,
): { answers: Answers; errors: FieldErrors } {
  const input =
    typeof answers === 'object' && answers !== null
      ? (answers as Record<string, unknown>)
      : {};
  const clean: Answers = {};
  const errors: FieldErrors = {};

  for (const question of sections.flatMap((section) => section.questions)) {
    const { key } = question;
    const raw = Object.hasOwn(input, key) ? input[key] : undefined;
    const checked = checkValue(question, raw, mode) ?? {};
    const { value } = checked;
    const empty = isEmptyAnswer(value);

    if (
      value !== undefined &&
      (mode === 'draft' || !empty || value === false)
    ) {
      clean[key] = value;
    }

    let error = checked.capError;
    if (mode === 'submit') {
      error ??= checked.error;
      if (question.required && empty) error ??= REQUIRED_MESSAGE[question.type];
    }
    if (error) errors[key] = error;
  }

  return { answers: clean, errors };
}
