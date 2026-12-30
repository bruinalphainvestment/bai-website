import { describe, expect, it } from 'vitest';

import type { FileInfo } from '@/lib/portal/data/shared';
import type { Answers, Question, QuestionType } from '@/lib/portal/types';

import { arrangeAnswers } from './reading';

function question(
  key: string,
  type: QuestionType,
  extra: Partial<Question> = {},
): Question {
  return {
    key,
    type,
    label: `About ${key}`,
    help: null,
    placeholder: null,
    required: false,
    options: [],
    allowOther: false,
    maxChoices: null,
    minWords: null,
    maxWords: null,
    scale: null,
    ...extra,
  };
}

const file = { id: 'file-1', filename: 'Resume.pdf' } as FileInfo;

/** Where each question of this form went. */
function arrange(
  questions: Question[],
  answers: Answers,
  {
    name = 'Maya Chen',
    /** Null when the cycle is gone. */
    currentQuestions = null as Question[] | null,
  } = {},
) {
  const section = { key: 's', title: 'Section', description: null };
  const reading = arrangeAnswers({
    name,
    email: 'maya@g.ucla.edu',
    form: [{ ...section, questions }],
    currentForm: currentQuestions && [
      { ...section, questions: currentQuestions },
    ],
    answers,
    files: { [file.id]: file },
  });
  return {
    ...reading,
    contacts: reading.contacts.map(({ question: { key }, label }) => [
      key,
      label,
    ]),
    /** Short ones that are in one list together, long ones by themselves. */
    below: reading.sections.flatMap(({ blocks }) =>
      blocks.map((block) =>
        block.type === 'short'
          ? block.questions.map(({ key }) => key)
          : block.question.key,
      ),
    ),
    unanswered: reading.unanswered.map(({ key }) => key),
  };
}

describe('arrangeAnswers', () => {
  it('says once what the top of the page says', () => {
    const { facts, isInBar, contacts, sections } = arrange(
      [
        question('name', 'shortText'),
        question('email', 'email'),
        question('grade', 'singleChoice', { showInList: true }),
        question('link', 'url'),
        question('phone', 'phone'),
        question('resume', 'file'),
      ],
      {
        name: ' maya chen',
        email: 'Maya@g.ucla.edu',
        grade: 'Junior',
        link: 'linkedin.com/in/maya',
        phone: '310 555 0100',
        resume: file.id,
      },
    );
    expect(facts).toBe('Junior');
    expect(isInBar).toBe(true);
    expect(contacts).toEqual([
      ['link', null],
      ['phone', 'About phone'],
      ['resume', null],
    ]);
    expect(sections).toEqual([]);
  });

  it('keeps an answer that differs from the top, or that the top can’t show', () => {
    const { below, contacts } = arrange(
      [
        question('name', 'shortText'),
        question('email', 'email'),
        question('link', 'url'),
        question('resume', 'file'),
      ],
      {
        name: 'Maya L. Chen',
        email: 'maya@example.com',
        link: 'ask me',
        resume: 'gone',
      },
    );
    expect(contacts).toEqual([]);
    expect(below).toEqual([['name', 'email', 'link', 'resume']]);
  });

  it('keeps what the bar would cut off', () => {
    const name = 'Maximiliana Konstantinopoulou de la Cruz';
    const majors =
      'Mathematics / Economics, with a minor in Statistics and more';
    const { facts, isInBar, below } = arrange(
      [
        question('name', 'shortText'),
        question('majors', 'shortText', { showInList: true }),
      ],
      { name, majors },
      { name },
    );
    expect(below).toEqual([['name']]);
    // The contact line has all of it, at every width.
    expect(isInBar).toBe(false);
    expect(facts).toBe(majors);
  });

  it('measures the name and the facts together, since they share the bar', () => {
    const isInBar = (name: string, majors: string) =>
      arrange(
        [question('majors', 'shortText', { showInList: true })],
        { majors },
        { name },
      ).isInBar;
    const letters = (amount: number) => 'a'.repeat(amount);
    expect(isInBar('Maya Chen', letters(49))).toBe(true);
    expect(isInBar(letters(30), 'Junior, Economics')).toBe(true);
    expect(isInBar(letters(30), letters(49))).toBe(false);
    expect(isInBar(letters(40), letters(49))).toBe(false);
    expect(isInBar('Maya Chen', letters(80))).toBe(false);
  });

  it('keeps a fact that means nothing without its question', () => {
    const marked = { showInList: true } as const;
    const { facts, below } = arrange(
      [
        question('grade', 'singleChoice', marked),
        question('free', 'singleChoice', marked),
        question('ambition', 'scale', marked),
        question('gpa', 'shortText', marked),
      ],
      { grade: 'Junior', free: 'Yes', ambition: '8', gpa: '3.9' },
    );
    expect(facts).toBe('Junior');
    expect(below).toEqual([['free', 'ambition', 'gpa']]);
  });

  it('takes the marks of the current form, also when the submitted one has others', () => {
    const { facts, below } = arrange(
      [
        question('grade', 'singleChoice'),
        question('food', 'shortText', { showInList: true }),
      ],
      { grade: 'Junior', food: 'Tacos' },
      {
        currentQuestions: [
          question('grade', 'singleChoice', { showInList: true }),
          question('food', 'shortText'),
        ],
      },
    );
    expect(facts).toBe('Junior');
    expect(below).toEqual([['food']]);
  });

  it('takes the marks of the current form when the submitted one has none', () => {
    const { facts, below } = arrange(
      [question('grade', 'singleChoice'), question('food', 'shortText')],
      { grade: 'Junior', food: 'Tacos' },
      {
        currentQuestions: [
          question('grade', 'singleChoice', { showInList: true }),
        ],
      },
    );
    expect(facts).toBe('Junior');
    expect(below).toEqual([['food']]);
  });

  it('names the question of a link or number that could be anyone’s', () => {
    const labels = (type: QuestionType, value: string) =>
      arrange([question('it', type)], { it: value }).contacts;
    expect(labels('phone', '310 555 0100')).toEqual([['it', 'About it']]);
    expect(labels('url', 'maya.example.com')).toEqual([['it', 'About it']]);
    expect(labels('url', 'https://www.linkedin.com/in/maya')).toEqual([
      ['it', null],
    ]);
    expect(labels('url', 'https://notlinkedin.com/in/maya')).toEqual([
      ['it', 'About it'],
    ]);
  });

  it('labels every link when there are several', () => {
    const { contacts } = arrange(
      [question('linkedin', 'url'), question('site', 'url')],
      { linkedin: 'linkedin.com/in/maya', site: 'maya.example.com' },
    );
    expect(contacts).toEqual([
      ['linkedin', 'About linkedin'],
      ['site', 'About site'],
    ]);
  });

  it('groups short answers in order and lists what has no answer', () => {
    const { below, unanswered } = arrange(
      [
        question('one', 'shortText'),
        question('two', 'ranking'),
        question('essay', 'longText'),
        question('agrees', 'confirm'),
        question('skipped', 'shortText'),
        question('none', 'multiChoice'),
      ],
      { one: 'a', two: ['x', 'y'], essay: 'Long', skipped: '', none: [] },
    );
    expect(below).toEqual([['one', 'two'], 'essay', ['agrees']]);
    expect(unanswered).toEqual(['skipped', 'none']);
  });
});
