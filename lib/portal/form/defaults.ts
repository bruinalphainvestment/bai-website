import { recordOf } from '../record';
import type { StageLabels } from '../stages';
import {
  STAGES,
  type Cycle,
  type EmailCopy,
  type Stage,
  type StageCopy,
} from '../types';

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
    'Bruin Alpha Investment is a student-run finance club with committees in wealth management, trading, consulting, and investment banking. Students of all majors and experience levels may apply.',
  steps: [
    {
      key: 'apply',
      title: 'Application',
      body: 'Submit the written application and your resume before the deadline.',
    },
    {
      key: 'coffee-chat',
      title: 'Coffee Chat',
      body: 'Selected applicants meet with a member of the club.',
    },
    {
      key: 'interview',
      title: 'Interview',
      body: 'Finalists interview with the club’s officers.',
    },
    {
      key: 'decision',
      title: 'Decision',
      body: 'Applicants are notified by email when decisions are posted.',
    },
  ],
  signInHelp:
    'Sign in with a Google account you check regularly. Updates are sent to that address.',
  upcomingMessage: 'Applications are not yet open.',
  closedMessage: 'We are no longer accepting applications for this cycle.',
  contactEmail: 'info@bruinalphainvestment.com',
};

export const DEFAULT_CONFIRMATION: Cycle['confirmation'] = {
  heading: 'Application received',
  body: 'Thank you for applying to Bruin Alpha Investment at UCLA. You can edit and resubmit your application until applications close. We will email you about next steps.',
};

export const DEFAULT_STAGES: Record<Stage, StageCopy> = {
  applied: {
    label: 'Applied',
    heading: 'Your application is under review',
    body: 'We will email you when your status changes.',
    ctaLabel: null,
    ctaUrl: null,
  },
  coffeeChat: {
    label: 'Coffee Chat',
    heading: 'You are invited to a coffee chat',
    body: 'The next step is a conversation with a member of the club. We will email you to arrange a time.',
    ctaLabel: null,
    ctaUrl: null,
  },
  finalRound: {
    label: 'Interview',
    heading: 'You are invited to interview',
    body: 'You will interview with the club’s officers. We will email you to arrange a time.',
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
    body: 'We are unable to offer you a place at this time. We will email you if one becomes available.',
    ctaLabel: null,
    ctaUrl: null,
  },
  rejected: {
    label: 'Not selected',
    heading: 'Your application was not selected',
    body: 'Thank you for applying to Bruin Alpha Investment at UCLA. We are unable to offer you membership this cycle. You are welcome to apply again.',
    ctaLabel: null,
    ctaUrl: null,
  },
};

/** The club's own names for the stages, or the usual ones when the cycle is gone. */
export function stageLabels(cycle: Cycle | null): StageLabels {
  const copy = cycle?.stages ?? DEFAULT_STAGES;
  return recordOf(STAGES, (stage) => copy[stage].label);
}

export const DEFAULT_EMAILS: Record<'received' | 'update', EmailCopy> = {
  received: {
    subject: 'Application received: {{cycle}}',
    body: 'Dear {{name}},\n\nWe have received your {{cycle}} application to Bruin Alpha Investment at UCLA. You can edit it until applications close.\n\nBruin Alpha Investment at UCLA',
  },
  update: {
    subject: 'Update to your {{cycle}} application',
    body: 'Dear {{name}},\n\nThe status of your {{cycle}} application has changed. Sign in to view it.\n\nBruin Alpha Investment at UCLA',
  },
};
