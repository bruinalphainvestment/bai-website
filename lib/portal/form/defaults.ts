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
    'Bruin Alpha Investment is a student-run finance club with committees in wealth management, trading, consulting, and investment banking. Applications are open to all majors and experience levels.',
  steps: [
    {
      key: 'apply',
      title: 'Application',
      body: 'Submit the written application and your resume before the deadline.',
    },
    {
      key: 'coffee-chat',
      title: 'Coffee Chat',
      body: 'Selected applicants meet with a current member.',
    },
    {
      key: 'interview',
      title: 'Interview',
      body: 'Finalists interview with the club’s officers.',
    },
    {
      key: 'decision',
      title: 'Decision',
      body: 'Decisions are posted here and announced by email.',
    },
  ],
  signInHelp:
    'Sign in with a Google account you check regularly. Updates are sent to that address.',
  upcomingMessage:
    'Applications are not yet open. Dates will be posted here.',
  closedMessage:
    'Applications are closed. Applicants can sign in to view their status.',
  contactEmail: 'info@bruinalphainvestment.com',
};

export const DEFAULT_CONFIRMATION: Cycle['confirmation'] = {
  heading: 'Application received',
  body: 'Thank you for applying to Bruin Alpha Investment at UCLA. You can edit and resubmit your application until the deadline. We will contact you by email about next steps.',
};

export const DEFAULT_STAGES: Record<Stage, StageCopy> = {
  applied: {
    label: 'Applied',
    heading: 'Your application is under review',
    body: 'The officers of Bruin Alpha Investment are reviewing applications. We will email you when your status changes.',
    ctaLabel: null,
    ctaUrl: null,
  },
  coffeeChat: {
    label: 'Coffee Chat',
    heading: 'You are invited to a coffee chat',
    body: 'The next step is a conversation with a current member of the club. We will email you to arrange a time.',
    ctaLabel: null,
    ctaUrl: null,
  },
  finalRound: {
    label: 'Interview',
    heading: 'You are invited to interview',
    body: 'The final step is an interview with the club’s officers. We will email you to arrange a time.',
    ctaLabel: null,
    ctaUrl: null,
  },
  accepted: {
    label: 'Accepted',
    heading: 'Congratulations',
    body: 'We are pleased to offer you membership in Bruin Alpha Investment at UCLA. We will email you with next steps.',
    ctaLabel: null,
    ctaUrl: null,
  },
  waitlisted: {
    label: 'Waitlisted',
    heading: 'You are on the waitlist',
    body: 'We are unable to offer you a place at this time. We will contact you by email if one becomes available.',
    ctaLabel: null,
    ctaUrl: null,
  },
  rejected: {
    label: 'Not selected',
    heading: 'Your application was not selected',
    body: 'Thank you for applying to Bruin Alpha Investment. We received more strong applications than we have places for, and we are unable to offer you membership this cycle. You are welcome to apply again.',
    ctaLabel: null,
    ctaUrl: null,
  },
};

export const DEFAULT_EMAILS: Record<'received' | 'update', EmailCopy> = {
  received: {
    subject: 'Application received: {{cycle}}',
    body: 'Dear {{name}},\n\nWe have received your {{cycle}} application to Bruin Alpha Investment at UCLA. You can edit it until the deadline and view your status at https://apply.bruinalphainvestment.com.\n\nBruin Alpha Investment at UCLA',
  },
  update: {
    subject: 'Update to your {{cycle}} application',
    body: 'Dear {{name}},\n\nThe status of your {{cycle}} application has changed. Sign in at https://apply.bruinalphainvestment.com to view it.\n\nBruin Alpha Investment at UCLA',
  },
};
