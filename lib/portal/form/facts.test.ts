import { describe, expect, it } from 'vitest';

import type { Question } from '../types';
import { factsOf, withoutMarks } from './facts';

const question = (key: string, extra: Partial<Question> = {}): Question => ({
  key,
  type: 'shortText',
  label: key,
  help: null,
  placeholder: null,
  required: true,
  options: [],
  allowOther: false,
  maxChoices: null,
  minWords: null,
  maxWords: null,
  scale: null,
  ...extra,
});

it('takes only the mark out of a form', () => {
  const section = { key: 'a', title: 'A', description: null };
  const marked = [
    { ...section, questions: [question('grade', { showInList: true })] },
  ];
  expect(withoutMarks(marked)).toStrictEqual([
    { ...section, questions: [question('grade')] },
  ]);
  expect(marked[0]?.questions[0]?.showInList).toBe(true);
});

describe('factsOf', () => {
  it('has the marked answers, in the order of the form', () => {
    const sections = [
      {
        key: 'a',
        title: 'A',
        description: null,
        questions: [
          question('grade', { showInList: true }),
          question('food'),
          question('majors', { showInList: true }),
          question('committees', { type: 'multiChoice', showInList: true }),
          question('empty', { showInList: true }),
          question('resume', { type: 'file', showInList: true }),
        ],
      },
    ];
    const answers = {
      grade: 'Junior',
      food: 'Tacos',
      majors: 'Economics',
      committees: ['Trading', 'Consulting'],
      empty: '',
      resume: 'file-id',
    };
    expect(factsOf(sections, answers).map(({ value }) => value)).toEqual([
      'Junior',
      'Economics',
      'Trading, Consulting',
    ]);
  });

  it('leaves out what means nothing without its question', () => {
    const shown = (value: string | string[] | boolean, type = 'shortText') =>
      factsOf(
        [
          {
            key: 'a',
            title: 'A',
            description: null,
            questions: [
              question('q', {
                type: type as Question['type'],
                showInList: true,
              }),
            ],
          },
        ],
        { q: value },
      ).length > 0;

    for (const value of [
      'Yes',
      'no',
      'Yes, every week',
      'None',
      'None of these',
      'N/A',
      'n/a.',
      'NA',
      'Not applicable',
      '4',
      '3.9',
      '3.9 / 4.0',
      '-',
    ]) {
      expect(shown(value), value).toBe(false);
    }
    expect(shown(['None'], 'multiChoice')).toBe(false);
    expect(shown(true, 'confirm')).toBe(false);
    expect(shown('8', 'scale')).toBe(false);
    expect(shown('310 555 0100', 'phone')).toBe(false);

    for (const value of [
      'Junior',
      '3rd year',
      'Class of 2028',
      'Nonprofit Management',
      'Norwegian',
      'Économie',
      '経済学',
    ]) {
      expect(shown(value), value).toBe(true);
    }
  });
});
