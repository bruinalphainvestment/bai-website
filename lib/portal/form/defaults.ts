import type { Cycle, EmailCopy, Stage, StageCopy } from '../types';

/**
 * Copy used when an officer leaves a field empty. The Studio also offers it as
 * the starting text of a new cycle, and the seed writes it.
 */
export type Landing = {
  heading: string;
  subheading: string | null;
  steps: { key: string; title: string; body: string | null }[];
  signInHelp: string | null;
  upcomingMessage: string;
  closedMessage: string;
  contactEmail: string;
};

export const DEFAULT_LANDING: Landing = {
  heading: 'Apply to Bruin Alpha Investment at UCLA',
  subheading:
    'We are a student-run finance club with committees in wealth management, trading, consulting, and investment banking. All majors and experience levels are welcome.',
  steps: [
    {
      key: 'apply',
      title: 'Apply',
      body: 'Sign in and fill out the application. Your answers save as you go, so you can stop and come back.',
    },
    {
      key: 'coffee-chat',
      title: 'Coffee Chat',
      body: 'Meet a member for a relaxed conversation about you and the club.',
    },
    {
      key: 'interview',
      title: 'Interview',
      body: 'Talk with our officers about your interests and how you think.',
    },
    {
      key: 'decision',
      title: 'Decision',
      body: 'We email you when there is news. Sign in here to read it.',
    },
  ],
  signInHelp:
    'Sign in with Google. Use an account you check often, because we send updates there.',
  upcomingMessage: 'Applications are not open yet. Please check back soon.',
  closedMessage:
    'Applications are closed. Thank you to everyone who applied. If you applied, sign in to see your status.',
  contactEmail: 'info@bruinalphainvestment.com',
};

export const DEFAULT_CONFIRMATION: Cycle['confirmation'] = {
  heading: 'We have your application',
  body: 'Thank you for applying to Bruin Alpha Investment at UCLA. You can edit and resubmit until applications close. We will email you when there is news.',
};

export const DEFAULT_STAGES: Record<Stage, StageCopy> = {
  applied: {
    label: 'Applied',
    heading: 'We have your application',
    body: 'Our officers read every application. We will email you when there is news.',
    ctaLabel: null,
    ctaUrl: null,
  },
  coffeeChat: {
    label: 'Coffee Chat',
    heading: 'We would like to meet you',
    body: 'You are invited to a coffee chat with a member of the club. It is a relaxed conversation, so just come as you are. We will email you to set up a time.',
    ctaLabel: null,
    ctaUrl: null,
  },
  finalRound: {
    label: 'Interview',
    heading: 'You are invited to interview',
    body: 'We enjoyed getting to know you and would like to talk more. We will email you with the details.',
    ctaLabel: null,
    ctaUrl: null,
  },
  accepted: {
    label: 'Accepted',
    heading: 'Welcome to the club',
    body: 'Congratulations. We are glad to offer you a place in Bruin Alpha Investment at UCLA. We will email you with next steps.',
    ctaLabel: null,
    ctaUrl: null,
  },
  waitlisted: {
    label: 'Waitlisted',
    heading: 'You are on the waitlist',
    body: 'We do not have a place for you right now, but we may have one soon. We will email you if that changes.',
    ctaLabel: null,
    ctaUrl: null,
  },
  rejected: {
    label: 'Not selected',
    heading: 'We are not able to offer you a place',
    body: 'Thank you for the time you put into your application. We had more good applicants than places, and we hope you will apply again.',
    ctaLabel: null,
    ctaUrl: null,
  },
};

export const DEFAULT_EMAILS: Record<'received' | 'update', EmailCopy> = {
  received: {
    subject: 'We have your {{cycle}} application',
    body: 'Hi {{name}},\n\nThank you for applying to Bruin Alpha Investment at UCLA. We have your {{cycle}} application.\n\nYou can edit it until applications close, and check your status at any time, at https://apply.bruinalphainvestment.com.\n\nBruin Alpha Investment at UCLA',
  },
  update: {
    subject: 'There is news on your {{cycle}} application',
    body: 'Hi {{name}},\n\nThere is news on your {{cycle}} application. Sign in at https://apply.bruinalphainvestment.com to read it.\n\nBruin Alpha Investment at UCLA',
  },
};
