import { describe, expect, it } from 'vitest';

import type { AnswerValue, FormSection, Question } from '../types';
import {
  countWords,
  MAX_TEXT_LENGTH,
  validateAnswers,
  type ValidationMode,
} from './validate';

function make(overrides: Partial<Question> = {}): Question {
  return {
    key: 'q',
    type: 'shortText',
    label: 'Question',
    help: null,
    placeholder: null,
    required: false,
    options: [],
    allowOther: false,
    maxChoices: null,
    minWords: null,
    maxWords: null,
    scale: null,
    ...overrides,
  };
}

function form(...questions: Question[]): FormSection[] {
  return [{ key: 's', title: 'S', description: null, questions }];
}

/** Runs one question and returns its cleaned value and error. */
function check(
  overrides: Partial<Question>,
  value: unknown,
  mode: ValidationMode = 'submit',
): { value: AnswerValue | undefined; error: string | undefined } {
  const { answers, errors } = validateAnswers(
    form(make(overrides)),
    value === undefined ? {} : { q: value },
    mode,
  );
  return { value: answers.q, error: errors.q };
}

const nWords = (count: number) => Array(count).fill('word').join(' ');

describe('countWords', () => {
  it.each([
    ['', 0],
    ['  \n\t ', 0],
    ['one', 1],
    ['  two   words\n', 2],
    ['non\u00a0breaking', 2],
    ["don't well-known", 2],
    ['🍕', 1],
    ['a \u200b b', 2],
  ])('%j has %i', (text, count) => {
    expect(countWords(text)).toBe(count);
  });
});

describe('any form', () => {
  it('drops unknown keys, inherited ones included', () => {
    const { answers, errors } = validateAnswers(
      form(make(), make({ key: 'toString' })),
      { q: 'hi', extra: 'x' },
      'submit',
    );
    expect(answers).toEqual({ q: 'hi' });
    expect(errors).toEqual({});
  });

  it.each([null, undefined, 'text', 3, []])(
    'accepts %j as no answers',
    (raw) => {
      expect(
        validateAnswers(form(make({ required: true })), raw, 'draft'),
      ).toEqual({ answers: {}, errors: {} });
      expect(
        validateAnswers(form(make({ required: true })), raw, 'submit').errors,
      ).toHaveProperty('q');
    },
  );

  it.each<[Question['type'], unknown]>([
    ['shortText', 5],
    ['shortText', ['a']],
    ['email', null],
    ['number', 3],
    ['scale', 3],
    ['singleChoice', ['A']],
    ['multiChoice', 'A'],
    ['ranking', { 0: 'A' }],
    ['file', true],
    ['confirm', 'true'],
  ])('drops a %s answer of the wrong type', (type, value) => {
    const overrides: Partial<Question> = {
      type,
      options: ['A', 'B'],
      scale: { min: 1, max: 5, minLabel: null, maxLabel: null },
      required: true,
    };
    expect(check(overrides, value, 'draft')).toEqual({});
    expect(check(overrides, value).value).toBeUndefined();
    expect(check(overrides, value).error).toBeTruthy();
  });

  it('reports every problem, not only the first', () => {
    const { errors } = validateAnswers(
      form(
        make({ key: 'a', required: true }),
        make({ key: 'b', type: 'email', required: true }),
        make({ key: 'c' }),
      ),
      { b: 'nope' },
      'submit',
    );
    expect(Object.keys(errors)).toEqual(['a', 'b']);
  });
});

describe('text', () => {
  it('requires more than invisible characters', () => {
    expect(check({ required: true }, ' \u200b\n').error).toBe(
      'Answer this question.',
    );
    expect(check({}, '   ')).toEqual({});
  });

  it('trims on submit but keeps a draft as typed', () => {
    expect(check({}, ' hi ').value).toBe('hi');
    expect(check({}, ' hi ', 'draft').value).toBe(' hi ');
    expect(check({}, '', 'draft').value).toBe('');
  });

  it('enforces word limits, both ends included', () => {
    const limits: Partial<Question> = {
      type: 'longText',
      minWords: 100,
      maxWords: 200,
    };
    expect(check(limits, nWords(99)).error).toBe(
      'Write at least 100 words. You have 99.',
    );
    expect(check(limits, nWords(100)).error).toBeUndefined();
    expect(check(limits, nWords(200)).error).toBeUndefined();
    expect(check(limits, nWords(201)).error).toBe(
      'Shorten this to 200 words or fewer. You have 201.',
    );
    expect(check(limits, nWords(1), 'draft').error).toBeUndefined();
    expect(check(limits, nWords(300), 'draft').error).toBeUndefined();
  });

  it('does not apply a minimum to a skipped optional question', () => {
    expect(check({ minWords: 50 }, '').error).toBeUndefined();
  });

  it('caps length in both modes and returns text that is safe to store', () => {
    const atCap = 'a'.repeat(MAX_TEXT_LENGTH);
    for (const mode of ['draft', 'submit'] as const) {
      expect(check({}, atCap, mode)).toEqual({ value: atCap });
      const over = check({}, `${atCap}a`, mode);
      expect(over.error).toBe('Shorten this to 20,000 characters or fewer.');
      expect(over.value).toBe(atCap);
    }
  });

  it('removes what Postgres cannot store', () => {
    expect(check({}, 'a\0b\ud83dc', 'draft').value).toBe('ab\ufffdc');
    expect(check({}, 'pizza 🍕', 'draft').value).toBe('pizza 🍕');
    // The cut falls inside the emoji.
    const split = `${'a'.repeat(MAX_TEXT_LENGTH - 1)}🍕`;
    expect(check({}, split, 'draft').value).toMatch(/a\ufffd$/);
  });
});

describe('email', () => {
  it.each(['joe@g.ucla.edu', ' joe.bruin+bai@ucla.edu '])('accepts %j', (v) => {
    expect(check({ type: 'email' }, v)).toEqual({ value: v.trim() });
  });
  it.each([
    'joe',
    'joe@ucla',
    'a b@ucla.edu',
    'joe@@ucla.edu',
    'joe@ucla..edu',
  ])('refuses %j', (v) => {
    expect(check({ type: 'email' }, v).error).toMatch(/full email/);
    expect(check({ type: 'email' }, v, 'draft').error).toBeUndefined();
  });
});

describe('phone', () => {
  it.each(['3105550123', '(310) 555-0123', '+44 20 7946 0958'])(
    'accepts %j',
    (v) => {
      expect(check({ type: 'phone' }, v).error).toBeUndefined();
    },
  );
  it.each(['555-0123', 'call me 3105550123', '1234567890123456'])(
    'refuses %j',
    (v) => {
      expect(check({ type: 'phone' }, v).error).toMatch(/phone number/);
    },
  );
});

describe('url', () => {
  it.each([
    ['linkedin.com/in/x', 'https://linkedin.com/in/x'],
    [
      ' https://www.linkedin.com/in/x?a=b ',
      'https://www.linkedin.com/in/x?a=b',
    ],
    ['//linkedin.com/in/x', 'https://linkedin.com/in/x'],
    ['http://example.com/a', 'http://example.com/a'],
    ['example.com:8080/a', 'https://example.com:8080/a'],
  ])('turns %j into %j', (input, output) => {
    expect(check({ type: 'url' }, input)).toEqual({ value: output });
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)//linkedin.com',
    'java\nscript:alert(1)',
    'javascript://linkedin.com/%0aalert(1)',
    'data:text/html,hi',
    'mailto:joe@ucla.edu',
    'ftp://example.com',
    'https://linkedin.com@evil.com/',
    'https://',
    'localhost:3000',
    'n/a',
    'Joe Bruin',
  ])('refuses %j', (input) => {
    expect(check({ type: 'url' }, input).error).toMatch(/full link/);
  });
});

describe('number', () => {
  it.each(['3.8', '-2', '0', '.5'])('accepts %j', (v) => {
    expect(check({ type: 'number' }, v)).toEqual({ value: v });
  });
  it.each(['1e5', 'NaN', '3,8', 'Infinity', '0x10', '3.8.1'])(
    'refuses %j',
    (v) => {
      expect(check({ type: 'number' }, v).error).toMatch(/number/);
    },
  );
});

describe.each(['singleChoice', 'dropdown'] as const)('%s', (type) => {
  const overrides: Partial<Question> = { type, options: ['A', 'B'] };

  it('accepts only its own options', () => {
    expect(check(overrides, 'A')).toEqual({ value: 'A' });
    expect(check(overrides, 'C')).toEqual({
      error: 'This option is no longer available. Choose another.',
    });
    expect(check(overrides, 'C', 'draft')).toEqual({});
    expect(check({ ...overrides, required: true }, '').error).toBe(
      'Choose an option.',
    );
  });

  it('accepts Other only when allowed, with text', () => {
    expect(check(overrides, 'Other: C').error).toBeTruthy();
    const other = { ...overrides, allowOther: true };
    expect(check(other, 'Other:  C ')).toEqual({ value: 'Other: C' });
    expect(check(other, 'Other: ').error).toBe(
      'Enter your answer for “Other”.',
    );
    expect(check(other, 'Other: ', 'draft')).toEqual({ value: 'Other: ' });
    expect(check(other, 'C').error).toBeTruthy();
  });
});

describe('multiChoice', () => {
  const overrides: Partial<Question> = {
    type: 'multiChoice',
    options: ['A', 'B', 'C'],
    maxChoices: 2,
  };

  it('enforces the maximum after removing repeats', () => {
    expect(check(overrides, ['A', 'A', 'B'])).toEqual({ value: ['A', 'B'] });
    expect(check(overrides, ['A', 'B', 'C']).error).toBe(
      'Choose no more than 2.',
    );
    expect(check(overrides, ['A', 'B', 'C'], 'draft').error).toBeUndefined();
  });

  it('counts Other as a choice and allows only one', () => {
    const other = { ...overrides, allowOther: true };
    expect(check(other, ['A', 'B', 'Other: x']).error).toBeTruthy();
    expect(check(other, ['Other: x', 'Other: y'])).toEqual({
      value: ['Other: x'],
    });
  });

  it('drops choices that are gone, and says so on submit', () => {
    expect(check(overrides, ['A', 'Z', 4], 'draft')).toEqual({ value: ['A'] });
    expect(check(overrides, ['A', 'Z']).error).toMatch(/no longer available/);
  });

  it('caps the Other text in a draft', () => {
    const long = `Other: ${'a'.repeat(MAX_TEXT_LENGTH)}`;
    expect(
      check({ ...overrides, allowOther: true }, ['A', long], 'draft').error,
    ).toMatch(/Shorten/);
  });

  it('requires at least one', () => {
    expect(check({ ...overrides, required: true }, []).error).toBe(
      'Choose at least one option.',
    );
    expect(check(overrides, [])).toEqual({});
    expect(check(overrides, [], 'draft')).toEqual({ value: [] });
  });
});

describe('ranking', () => {
  const overrides: Partial<Question> = {
    type: 'ranking',
    options: ['A', 'B', 'C'],
    required: true,
  };

  it('accepts only a full permutation', () => {
    expect(check(overrides, ['C', 'A', 'B'])).toEqual({
      value: ['C', 'A', 'B'],
    });
    for (const bad of [
      ['A', 'B'],
      ['A', 'B', 'B'],
      ['A', 'B', 'C', 'C'],
      ['A', 'B', 'Z'],
    ]) {
      expect(check(overrides, bad).error).toBe('Rank all 3 options.');
    }
    expect(check(overrides, []).error).toBe('Rank every option.');
  });

  it('may be skipped when optional, but not half done', () => {
    expect(check({ ...overrides, required: false }, [])).toEqual({});
    expect(check({ ...overrides, required: false }, ['A']).error).toBeTruthy();
  });

  it('keeps a partial draft', () => {
    expect(check(overrides, ['B', 'Z', 'B'], 'draft')).toEqual({
      value: ['B'],
    });
  });
});

describe('scale', () => {
  const overrides: Partial<Question> = {
    type: 'scale',
    scale: { min: 1, max: 10, minLabel: null, maxLabel: null },
    required: true,
  };

  it.each(['1', '10'])('accepts %j', (v) => {
    expect(check(overrides, v)).toEqual({ value: v });
  });
  it.each(['0', '11', '5.5', 'five', '1e1'])('refuses %j', (v) => {
    expect(check(overrides, v)).toEqual({
      error: 'Choose a number from 1 to 10.',
    });
  });
  it('requires an answer', () => {
    expect(check(overrides, '').error).toBe('Choose a number.');
  });
});

describe('file and confirm', () => {
  it('requires a file id', () => {
    expect(check({ type: 'file', required: true }, 'file_1')).toEqual({
      value: 'file_1',
    });
    expect(check({ type: 'file', required: true }, '').error).toBe(
      'Upload a file.',
    );
  });

  it('requires true only when the box is required', () => {
    expect(check({ type: 'confirm', required: true }, true)).toEqual({
      value: true,
    });
    expect(check({ type: 'confirm', required: true }, false).error).toBe(
      'Check this box to continue.',
    );
    expect(check({ type: 'confirm' }, false)).toEqual({ value: false });
  });
});

describe('pasted characters nobody can see', () => {
  it.each([
    ['phone', '\u202a310\u2011555\u20110123\u202c', '310-555-0123'],
    ['number', '\u22123.8', '-3.8'],
    ['email', '\u200bjoe@g.ucla.edu', 'joe@g.ucla.edu'],
    [
      'url',
      '\u200bhttps://linkedin.com/in/x\u200b',
      'https://linkedin.com/in/x',
    ],
  ] as const)('are removed from a %s', (type, pasted, clean) => {
    expect(check({ type }, pasted)).toEqual({ value: clean, error: undefined });
  });
});

describe('a choice that was removed after it was saved', () => {
  it.each([
    ['multiChoice', ['A', 'Z'], ['A']],
    ['ranking', ['A', 'Z', 'B'], ['A', 'B']],
  ] as const)(
    'goes away for %s when the form starts from the draft',
    (type, saved, clean) => {
      const question = { type, options: ['A', 'B'], required: true };
      expect(check(question, saved).error).toBeTruthy();
      const draft = check(question, saved, 'draft').value;
      expect(draft).toEqual(clean);
      expect(check(question, draft).error).toBeUndefined();
    },
  );
});
