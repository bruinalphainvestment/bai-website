import { describe, expect, it } from 'vitest';

import {
  applicationCycleDoc,
  applicationPortalDoc,
} from '@/sanity/seed/application-content';

import { STAGES } from '../types';
import {
  DEFAULT_CONFIRMATION,
  DEFAULT_EMAILS,
  DEFAULT_LANDING,
  DEFAULT_STAGES,
} from './defaults';
import { normalizeCycle, normalizeLanding } from './normalize';

function questionsOf(...questions: unknown[]) {
  const cycle = normalizeCycle({
    _id: 'c',
    sections: [{ _key: 's', title: 'S', questions }],
  });
  return cycle?.sections.flatMap((section) => section.questions) ?? [];
}

describe('normalizeCycle', () => {
  it('is null when there is no document', () => {
    expect(normalizeCycle(null)).toBeNull();
    expect(normalizeCycle(undefined)).toBeNull();
  });

  it('fills everything missing with defaults', () => {
    expect(normalizeCycle({ _id: 'drafts.abc' })).toEqual({
      id: 'abc',
      title: 'Current',
      opensAt: null,
      closesAt: null,
      intro: null,
      sections: [],
      confirmation: DEFAULT_CONFIRMATION,
      stages: DEFAULT_STAGES,
      emails: DEFAULT_EMAILS,
    });
  });

  it('fills single missing fields and keeps the rest', () => {
    const cycle = normalizeCycle({
      _id: 'c',
      stages: { accepted: { heading: ' You are in ', body: '  ' } },
      emails: { update: { subject: 'News' } },
    });
    expect(cycle?.stages.accepted).toEqual({
      ...DEFAULT_STAGES.accepted,
      heading: 'You are in',
    });
    expect(cycle?.emails.update).toEqual({
      subject: 'News',
      body: DEFAULT_EMAILS.update.body,
    });
    expect(Object.keys(cycle?.stages ?? {})).toEqual([...STAGES]);
  });

  it('shows a stage button only with a label and a safe link', () => {
    const cta = (ctaLabel: unknown, ctaUrl: unknown) => {
      const stage = normalizeCycle({
        _id: 'c',
        stages: { coffeeChat: { ctaLabel, ctaUrl } },
      })?.stages.coffeeChat;
      return [stage?.ctaLabel, stage?.ctaUrl];
    };
    expect(cta('Pick a time', 'https://cal.com/bai')).toEqual([
      'Pick a time',
      'https://cal.com/bai',
    ]);
    expect(cta('Pick a time', undefined)).toEqual([null, null]);
    expect(cta(undefined, 'https://cal.com/bai')).toEqual([null, null]);
    expect(cta('Pick a time', 'javascript:alert(1)')).toEqual([null, null]);
  });

  it('drops malformed questions and keeps the good ones', () => {
    const questions = questionsOf(
      null,
      'text',
      { _key: 'no-label', type: 'shortText' },
      { _key: 'blank-label', type: 'shortText', label: '  ' },
      { _key: 'no-type', label: 'Q' },
      { _key: 'bad-type', type: 'essay', label: 'Q' },
      { type: 'shortText', label: 'No key' },
      { _key: 'no-options', type: 'dropdown', label: 'Q' },
      {
        _key: 'blank-options',
        type: 'ranking',
        label: 'Q',
        options: [' ', null],
      },
      {
        _key: 'bad-scale',
        type: 'scale',
        label: 'Q',
        scale: { min: 5, max: 5 },
      },
      { _key: 'good', type: 'shortText', label: ' Name ' },
      { _key: 'good', type: 'shortText', label: 'Same key' },
    );
    expect(questions).toEqual([
      {
        key: 'good',
        type: 'shortText',
        label: 'Name',
        help: null,
        placeholder: null,
        required: false,
        options: [],
        allowOther: false,
        maxChoices: null,
        minWords: null,
        maxWords: null,
        scale: null,
      },
    ]);
  });

  it('drops sections with no usable questions', () => {
    const cycle = normalizeCycle({
      _id: 'c',
      sections: [
        { _key: 'a', title: 'Empty' },
        { questions: [{ _key: 'q', type: 'file', label: 'Resume' }] },
      ],
    });
    expect(cycle?.sections).toHaveLength(1);
    expect(cycle?.sections[0]).toMatchObject({
      key: 'section-2',
      title: 'Part 2',
    });
  });

  it('trims choices and removes blanks and repeats', () => {
    const [question] = questionsOf({
      _key: 'q',
      type: 'multiChoice',
      label: 'Q',
      options: ['A ', 'A', '', 'B'],
      allowOther: true,
      maxChoices: 2,
    });
    expect(question).toMatchObject({
      options: ['A', 'B'],
      allowOther: true,
      maxChoices: 2,
    });
  });

  it('ignores settings left over from another type', () => {
    const [question] = questionsOf({
      _key: 'q',
      type: 'confirm',
      label: 'Q',
      options: ['A', 'B'],
      allowOther: true,
      maxChoices: 2,
      minWords: 5,
      maxWords: 10,
      placeholder: 'x',
      scale: { min: 1, max: 5 },
    });
    expect(question).toMatchObject({
      options: [],
      allowOther: false,
      maxChoices: null,
      minWords: null,
      maxWords: null,
      placeholder: null,
      scale: null,
    });
  });

  it('defaults a scale to 1-10 and drops a minimum above the maximum', () => {
    const [scale, limits] = questionsOf(
      { _key: 'a', type: 'scale', label: 'Q' },
      { _key: 'b', type: 'longText', label: 'Q', minWords: 200, maxWords: 100 },
    );
    expect(scale?.scale).toEqual({
      min: 1,
      max: 10,
      minLabel: null,
      maxLabel: null,
    });
    expect(limits).toMatchObject({ minWords: null, maxWords: 100 });
  });
});

describe('normalizeLanding', () => {
  it('uses the defaults before the document exists', () => {
    expect(normalizeLanding(null)).toEqual(DEFAULT_LANDING);
  });

  it('keeps cleared optional fields empty and fills required ones', () => {
    expect(
      normalizeLanding({
        heading: 'Join us',
        steps: [
          { _key: 'a', title: 'Apply' },
          { _key: 'b', body: 'No title' },
        ],
      }),
    ).toEqual({
      ...DEFAULT_LANDING,
      heading: 'Join us',
      subheading: null,
      signInHelp: null,
      steps: [{ key: 'a', title: 'Apply', body: null }],
    });
  });
});

describe('seed content', () => {
  const cycle = normalizeCycle(applicationCycleDoc);
  const questions = cycle?.sections.flatMap((section) => section.questions);

  it('survives normalization whole, with last fall’s questions in order', () => {
    expect(
      questions?.map(({ label, type, required }) => [label, type, required]),
    ).toEqual([
      ['First and Last Name', 'shortText', true],
      ['What is your UCLA email?', 'email', true],
      ['What grade level are you?', 'singleChoice', true],
      ['What are your major(s) / minor(s)?', 'shortText', true],
      ['Upload your resume', 'file', true],
      ['LinkedIn Profile URL', 'url', false],
      [
        'Are you able to commit to weekly meetings on Wednesdays from 6:00 - 7:50 PM?',
        'singleChoice',
        true,
      ],
      [
        'Rank each committee based upon your interest (this is non-binding)',
        'ranking',
        true,
      ],
      [
        'If you could only eat one food for the rest of your life, what would it be?',
        'shortText',
        true,
      ],
      ['Rate your ambition on a scale of 1-10', 'scale', true],
      ['Tell me about a problem that you solved', 'longText', true],
      [
        'What was the most creative thing you have ever thought of or done?',
        'longText',
        true,
      ],
      ['Questions for us?', 'shortText', false],
    ]);
  });

  it('stays closed until an officer sets the dates', () => {
    expect(cycle).toMatchObject({ opensAt: null, closesAt: null });
  });

  it('matches the landing page defaults', () => {
    expect(normalizeLanding(applicationPortalDoc)).toEqual(DEFAULT_LANDING);
  });

  it('never reveals an outcome in the update email', () => {
    const { subject, body } = DEFAULT_EMAILS.update;
    expect(`${subject} ${body}`).not.toMatch(
      /accept|congrat|reject|waitlist|interview|coffee|sorry|unfortunately/i,
    );
  });
});
