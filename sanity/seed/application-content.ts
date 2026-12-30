/**
 * The first application cycle and the portal page, as Sanity documents. The
 * questions are last fall's Google Form, in the same words and order. Dates are
 * left out on purpose: the cycle stays closed until an officer sets them.
 */
import {
  DEFAULT_CONFIRMATION,
  DEFAULT_EMAILS,
  DEFAULT_LANDING,
  DEFAULT_STAGES,
} from '../../lib/portal/form/defaults';
import { STAGES, type QuestionType } from '../../lib/portal/types';

type QuestionSettings = {
  required?: boolean;
  help?: string;
  options?: string[];
  minWords?: number;
  maxWords?: number;
  scale?: { min: number; max: number };
  showInList?: boolean;
};

function question(
  key: string,
  type: QuestionType,
  label: string,
  settings: QuestionSettings = {},
) {
  return {
    _key: key,
    _type: 'applicationQuestion',
    label,
    type,
    required: true,
    ...settings,
  };
}

function section(
  key: string,
  title: string,
  questions: ReturnType<typeof question>[],
) {
  return { _key: key, _type: 'applicationSection', title, questions };
}

export const applicationCycleDoc = {
  _id: 'applicationCycle-winter-2027',
  _type: 'applicationCycle',
  title: 'Winter 2027',
  intro:
    'Thank you for your interest in Bruin Alpha Investment at UCLA. We want to get to know you, so answer in your own words. Your answers save as you go.',
  sections: [
    section('about-you', 'About You', [
      question('name', 'shortText', 'First and Last Name'),
      question('email', 'email', 'What is your UCLA email?'),
      question('grade', 'singleChoice', 'What grade level are you?', {
        options: ['Freshman', 'Sophomore', 'Junior', 'Senior'],
        showInList: true,
      }),
      question('majors', 'shortText', 'What are your major(s) / minor(s)?', {
        showInList: true,
      }),
      question('resume', 'file', 'Upload your resume'),
      question('linkedin', 'url', 'LinkedIn Profile URL', { required: false }),
    ]),
    section('commitment', 'Commitment and Committees', [
      question(
        'weekly-meetings',
        'singleChoice',
        'Are you able to commit to weekly meetings on Wednesdays from 6:00 - 7:50 PM?',
        { options: ['Yes', 'No'] },
      ),
      question(
        'committees',
        'ranking',
        'Rank each committee based upon your interest (this is non-binding)',
        {
          options: [
            'Wealth Management',
            'Trading',
            'Consulting',
            'Investment Banking',
          ],
        },
      ),
    ]),
    section('get-to-know-you', 'Getting to Know You', [
      question(
        'one-food',
        'shortText',
        'If you could only eat one food for the rest of your life, what would it be?',
        { minWords: 1, maxWords: 5 },
      ),
      question('ambition', 'scale', 'Rate your ambition on a scale of 1-10', {
        scale: { min: 1, max: 10 },
      }),
      question(
        'problem-solved',
        'longText',
        'Tell me about a problem that you solved',
        { minWords: 100, maxWords: 200 },
      ),
      question(
        'most-creative',
        'longText',
        'What was the most creative thing you have ever thought of or done?',
        { minWords: 50, maxWords: 150 },
      ),
    ]),
    section('questions-for-us', 'Anything Else', [
      question('questions-for-us', 'shortText', 'Questions for us?', {
        required: false,
      }),
    ]),
  ],
  confirmation: DEFAULT_CONFIRMATION,
  stages: Object.fromEntries(
    STAGES.map((stage) => {
      const { label, heading, body } = DEFAULT_STAGES[stage];
      return [stage, { label, heading, body }];
    }),
  ),
  emails: DEFAULT_EMAILS,
};

const { steps, ...landing } = DEFAULT_LANDING;

export const applicationPortalDoc = {
  _id: 'applicationPortal',
  _type: 'applicationPortal',
  currentCycle: { _type: 'reference', _ref: applicationCycleDoc._id },
  ...landing,
  steps: steps.map(({ key, title, body }) => ({
    _key: key,
    _type: 'portalStep',
    title,
    body,
  })),
};
