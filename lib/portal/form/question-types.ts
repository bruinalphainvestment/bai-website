import type { QuestionType } from '../types';

/**
 * Which settings apply to which question types. The Studio schema uses this to
 * show and check settings, and `normalize.ts` to ignore leftovers from a
 * question whose type was changed.
 */
export const TYPES_WITH_OPTIONS: readonly QuestionType[] = [
  'singleChoice',
  'dropdown',
  'multiChoice',
  'ranking',
];

export const TYPES_WITH_OTHER: readonly QuestionType[] = [
  'singleChoice',
  'dropdown',
  'multiChoice',
];

export const TYPES_WITH_WORD_LIMITS: readonly QuestionType[] = [
  'shortText',
  'longText',
];

export const TYPES_WITH_PLACEHOLDER: readonly QuestionType[] = [
  'shortText',
  'longText',
  'email',
  'phone',
  'url',
  'number',
];

export const DEFAULT_SCALE = { min: 1, max: 10 } as const;

/** An "Other" answer is stored as `Other: <what they typed>`. */
export const OTHER_PREFIX = 'Other: ';
