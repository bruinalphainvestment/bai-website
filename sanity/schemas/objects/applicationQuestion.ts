import { defineArrayMember, defineField, defineType } from 'sanity';

import {
  DEFAULT_SCALE,
  TYPES_WITH_OPTIONS,
  TYPES_WITH_OTHER,
  TYPES_WITH_PLACEHOLDER,
  TYPES_WITH_WORD_LIMITS,
} from '../../../lib/portal/form/question-types';
import { QUESTION_TYPES, type QuestionType } from '../../../lib/portal/types';

const TYPE_TITLES: Record<QuestionType, string> = {
  shortText: 'Short answer',
  longText: 'Paragraph',
  email: 'Email address',
  phone: 'Phone number',
  url: 'Link',
  number: 'Number',
  singleChoice: 'Multiple choice (pick one)',
  dropdown: 'Dropdown (pick one)',
  multiChoice: 'Checkboxes (pick several)',
  ranking: 'Rank the choices',
  scale: 'Rating scale',
  file: 'File upload',
  confirm: 'Checkbox to agree',
};

const MAX_SCALE_POINTS = 11;

/** Well inside the length an answer is cut at, so the minimum can be met. */
const MAX_MIN_WORDS = 2_000;

type QuestionParent = {
  type?: QuestionType;
  options?: string[];
  allowOther?: boolean;
  minWords?: number;
};

/**
 * Whether the question being edited has one of these types. Sanity validates
 * hidden fields too, so every rule below asks this first.
 */
function isType(parent: unknown, types: readonly QuestionType[]): boolean {
  const type = (parent as QuestionParent | undefined)?.type;
  return type !== undefined && types.includes(type);
}

function hiddenUnless(types: readonly QuestionType[]) {
  return ({ parent }: { parent?: unknown }) => !isType(parent, types);
}

function isWholeNumberFrom1(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

export const applicationQuestion = defineType({
  name: 'applicationQuestion',
  title: 'Question',
  type: 'object',
  fields: [
    defineField({
      name: 'label',
      title: 'Question',
      type: 'text',
      rows: 2,
      description:
        'The question as applicants read it. Leave out word limits and "optional": the form shows those from the settings below.',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'type',
      title: 'Answer Type',
      type: 'string',
      initialValue: 'shortText',
      options: {
        list: QUESTION_TYPES.map((value) => ({
          value,
          title: TYPE_TITLES[value],
        })),
      },
      description:
        'Changing this while applications are open clears answers that no longer fit.',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'required',
      title: 'Required',
      type: 'boolean',
      initialValue: true,
      description: 'When on, applicants cannot submit without an answer.',
    }),
    defineField({
      name: 'showInList',
      title: 'Show to Officers Beside the Name',
      type: 'boolean',
      initialValue: false,
      description:
        'For short answers officers look for first, such as year and major. Two or three at most.',
    }),
    defineField({
      name: 'help',
      title: 'Help Text',
      type: 'text',
      rows: 2,
      description: 'Optional. Shown in small text under the question.',
    }),
    defineField({
      name: 'placeholder',
      title: 'Example Text',
      type: 'string',
      description:
        'Optional. Gray text in the empty box. It disappears when someone types, so put instructions in Help Text.',
      hidden: hiddenUnless(TYPES_WITH_PLACEHOLDER),
    }),
    defineField({
      name: 'options',
      title: 'Choices',
      type: 'array',
      of: [defineArrayMember({ type: 'string' })],
      description:
        'Shown in this order. Renaming or removing a choice while applications are open clears it for anyone who picked it.',
      hidden: hiddenUnless(TYPES_WITH_OPTIONS),
      validation: (rule) =>
        rule.custom<string[]>((value, { parent }) => {
          if (!isType(parent, TYPES_WITH_OPTIONS)) return true;
          const options = (value ?? []).map((option) => option?.trim() ?? '');
          if (options.length < 2) return 'Add at least two choices.';
          if (options.includes(''))
            return 'Fill in or remove the empty choice.';
          if (new Set(options).size !== options.length) {
            return 'Two choices are the same. Change or remove one.';
          }
          const { allowOther } = parent as QuestionParent;
          if (
            isType(parent, TYPES_WITH_OTHER) &&
            allowOther &&
            options.some((option) => /^other(:|$)/i.test(option))
          ) {
            return 'Remove the "Other" choice. "Add an Other Choice" already adds it.';
          }
          return true;
        }),
    }),
    defineField({
      name: 'allowOther',
      title: 'Add an "Other" Choice',
      type: 'boolean',
      initialValue: false,
      description: 'Adds a last choice with a box to type in.',
      hidden: hiddenUnless(TYPES_WITH_OTHER),
    }),
    defineField({
      name: 'maxChoices',
      title: 'Most Choices Allowed',
      type: 'number',
      description: 'Leave empty for no limit.',
      hidden: hiddenUnless(['multiChoice']),
      validation: (rule) =>
        rule.custom<number>((value, { parent }) => {
          if (!isType(parent, ['multiChoice']) || value === undefined) {
            return true;
          }
          if (!isWholeNumberFrom1(value))
            return 'Use a whole number, 1 or more.';
          const { options = [], allowOther } = parent as QuestionParent;
          return value <= options.length + (allowOther ? 1 : 0)
            ? true
            : 'This is more than the number of choices.';
        }),
    }),
    defineField({
      name: 'minWords',
      title: 'Fewest Words',
      type: 'number',
      description: 'Leave empty for no minimum.',
      hidden: hiddenUnless(TYPES_WITH_WORD_LIMITS),
      validation: (rule) =>
        rule.custom<number>((value, { parent }) => {
          if (!isType(parent, TYPES_WITH_WORD_LIMITS) || value === undefined) {
            return true;
          }
          if (!isWholeNumberFrom1(value))
            return 'Use a whole number, 1 or more.';
          return value <= MAX_MIN_WORDS
            ? true
            : `Ask for ${MAX_MIN_WORDS} words at most.`;
        }),
    }),
    defineField({
      name: 'maxWords',
      title: 'Most Words',
      type: 'number',
      description: 'Leave empty for no maximum.',
      hidden: hiddenUnless(TYPES_WITH_WORD_LIMITS),
      validation: (rule) =>
        rule.custom<number>((value, { parent }) => {
          if (!isType(parent, TYPES_WITH_WORD_LIMITS) || value === undefined) {
            return true;
          }
          if (!isWholeNumberFrom1(value))
            return 'Use a whole number, 1 or more.';
          const { minWords } = parent as QuestionParent;
          return minWords === undefined || minWords <= value
            ? true
            : 'This must be at least the fewest words.';
        }),
    }),
    defineField({
      name: 'scale',
      title: 'Scale',
      type: 'object',
      options: { columns: 2 },
      initialValue: { ...DEFAULT_SCALE },
      hidden: hiddenUnless(['scale']),
      validation: (rule) =>
        rule.custom<{ min?: number; max?: number }>((value, { parent }) => {
          if (!isType(parent, ['scale'])) return true;
          const { min, max } = value ?? {};
          if (min === undefined || max === undefined) {
            return 'Set the lowest and highest numbers.';
          }
          if (!Number.isInteger(min) || !Number.isInteger(max)) {
            return 'Use whole numbers.';
          }
          if (min >= max) return 'The highest number must be above the lowest.';
          return max - min < MAX_SCALE_POINTS
            ? true
            : `Use at most ${MAX_SCALE_POINTS} points, or choose the "Number" type.`;
        }),
      fields: [
        defineField({ name: 'min', title: 'Lowest Number', type: 'number' }),
        defineField({ name: 'max', title: 'Highest Number', type: 'number' }),
        defineField({
          name: 'minLabel',
          title: 'Label for the Lowest',
          type: 'string',
          description: 'Optional, such as "Not at all".',
        }),
        defineField({
          name: 'maxLabel',
          title: 'Label for the Highest',
          type: 'string',
          description: 'Optional, such as "Very much".',
        }),
      ],
    }),
  ],
  preview: {
    select: { label: 'label', type: 'type', required: 'required' },
    prepare({ label, type, required }) {
      const typeTitle = TYPE_TITLES[type as QuestionType] ?? 'No type chosen';
      return {
        title: label ?? 'New question',
        subtitle: required ? `${typeTitle} · Required` : typeTitle,
      };
    },
  },
});
