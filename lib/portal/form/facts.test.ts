import { describe, expect, it } from 'vitest';

import type { Question } from '../types';
import { factsOf } from './facts';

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
});
