import { defineArrayMember, defineField, defineType } from 'sanity';

import {
  DEFAULT_CONFIRMATION,
  DEFAULT_EMAILS,
  DEFAULT_STAGES,
} from '../../lib/portal/form/defaults';
import { parseWebUrl } from '../../lib/portal/form/web-url';
import { STAGES, type Stage } from '../../lib/portal/types';

const STAGE_FIELDS: Record<Stage, { title: string; description: string }> = {
  applied: {
    title: 'Applied',
    description: 'Shown from the moment someone submits.',
  },
  coffeeChat: {
    title: 'Coffee Chat',
    description: 'Invited to a coffee chat.',
  },
  finalRound: {
    title: 'Interview (final round)',
    description: 'Invited to interview.',
  },
  accepted: {
    title: 'Accepted',
    description:
      'Offered a place. Anyone can find this text, so do not put a private group or Slack link here.',
  },
  waitlisted: { title: 'Waitlisted', description: 'On the waitlist.' },
  rejected: { title: 'Not Selected', description: 'Not offered a place.' },
};

const PACIFIC_TIME = {
  displayTimeZone: 'America/Los_Angeles',
  allowTimeZoneSwitch: false,
  // No timeStep: it also rounds typed times down, so 11:59 PM becomes 11:45.
};

const PLACEHOLDER_HELP =
  "You can use {{name}} for the applicant's name and {{cycle}} for the title of this cycle.";

function stageField(name: Stage) {
  const { label, heading, body } = DEFAULT_STAGES[name];
  return defineField({
    name,
    ...STAGE_FIELDS[name],
    type: 'object',
    options: { collapsible: true, collapsed: true },
    initialValue: { label, heading, body },
    fields: [
      defineField({
        name: 'label',
        title: 'Stage Name',
        type: 'string',
        description: 'A word or two, for the progress tracker.',
        validation: (rule) => rule.required(),
      }),
      defineField({
        name: 'heading',
        title: 'Heading',
        type: 'string',
        validation: (rule) => rule.required(),
      }),
      defineField({
        name: 'body',
        title: 'Message',
        type: 'text',
        rows: 4,
        validation: (rule) => rule.required(),
      }),
      defineField({
        name: 'ctaLabel',
        title: 'Button Text',
        type: 'string',
        description: 'Optional, such as "Pick a time". Needs a button link.',
        validation: (rule) =>
          rule.custom<string>((value, { parent }) =>
            value && !(parent as { ctaUrl?: string } | undefined)?.ctaUrl
              ? 'Add a button link, or clear the button text.'
              : true,
          ),
      }),
      defineField({
        name: 'ctaUrl',
        title: 'Button Link',
        type: 'string',
        description: 'Optional. A full link, such as a sign-up page.',
        validation: (rule) =>
          rule.custom<string>((value, { parent }) => {
            if (!value) return true;
            if (!parseWebUrl(value)) {
              return 'Use a full link that starts with https://.';
            }
            return (parent as { ctaLabel?: string } | undefined)?.ctaLabel
              ? true
              : 'Add the button text, or clear the button link.';
          }),
      }),
    ],
  });
}

function emailField(
  name: keyof typeof DEFAULT_EMAILS,
  title: string,
  description: string,
) {
  return defineField({
    name,
    title,
    description,
    type: 'object',
    options: { collapsible: true, collapsed: false },
    initialValue: { ...DEFAULT_EMAILS[name] },
    fields: [
      defineField({
        name: 'subject',
        title: 'Subject',
        type: 'string',
        description: PLACEHOLDER_HELP,
        validation: (rule) => rule.required(),
      }),
      defineField({
        name: 'body',
        title: 'Message',
        type: 'text',
        rows: 8,
        description: `Plain text. ${PLACEHOLDER_HELP}`,
        validation: (rule) => rule.required(),
      }),
    ],
  });
}

export const applicationCycle = defineType({
  name: 'applicationCycle',
  title: 'Application Cycle',
  type: 'document',
  groups: [
    { name: 'setup', title: 'Dates & Intro', default: true },
    { name: 'questions', title: 'Questions' },
    { name: 'messages', title: 'Status Messages' },
    { name: 'emails', title: 'Emails' },
  ],
  fields: [
    defineField({
      name: 'title',
      title: 'Title',
      type: 'string',
      group: 'setup',
      description:
        'The season, such as "Winter 2027". Applicants see it. Everything in this document is public, so never put applicant names or private links in it. For a new season, duplicate the last cycle, change the title and dates, then choose it in Portal Page.',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'opensAt',
      title: 'Opens',
      type: 'datetime',
      group: 'setup',
      options: PACIFIC_TIME,
      description:
        'Pacific time. Applications stay closed while this is empty.',
    }),
    defineField({
      name: 'closesAt',
      title: 'Closes',
      type: 'datetime',
      group: 'setup',
      options: PACIFIC_TIME,
      description:
        'Pacific time. Nobody can submit or edit from this moment on. Leave empty for no deadline.',
      validation: (rule) =>
        rule.custom<string>((value, { document }) => {
          const opensAt = document?.opensAt as string | undefined;
          if (!value || !opensAt) return true;
          return Date.parse(value) > Date.parse(opensAt)
            ? true
            : 'This must be after the opening time.';
        }),
    }),
    defineField({
      name: 'intro',
      title: 'Intro',
      type: 'text',
      rows: 4,
      group: 'setup',
      description: 'Optional. Shown at the top of the application.',
    }),
    defineField({
      name: 'sections',
      title: 'Sections',
      type: 'array',
      group: 'questions',
      description:
        'The application, in order. Drag to reorder. Try not to change questions once applications are open: applicants who already submitted will not see the change unless they come back.',
      validation: (rule) => rule.required().min(1),
      of: [
        defineArrayMember({
          type: 'object',
          name: 'applicationSection',
          title: 'Section',
          fields: [
            defineField({
              name: 'title',
              title: 'Title',
              type: 'string',
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'description',
              title: 'Description',
              type: 'text',
              rows: 2,
              description: 'Optional. Shown under the section title.',
            }),
            defineField({
              name: 'questions',
              title: 'Questions',
              type: 'array',
              of: [defineArrayMember({ type: 'applicationQuestion' })],
              validation: (rule) => rule.required().min(1),
            }),
          ],
          preview: {
            select: { title: 'title', questions: 'questions' },
            prepare({ title, questions }) {
              const count = Object.keys(questions ?? {}).length;
              return {
                title: title ?? 'Section',
                subtitle: count === 1 ? '1 question' : `${count} questions`,
              };
            },
          },
        }),
      ],
    }),
    defineField({
      name: 'confirmation',
      title: 'After Submitting',
      type: 'object',
      group: 'messages',
      options: { collapsible: true, collapsed: false },
      description: 'Shown right after someone submits.',
      initialValue: { ...DEFAULT_CONFIRMATION },
      fields: [
        defineField({
          name: 'heading',
          title: 'Heading',
          type: 'string',
          validation: (rule) => rule.required(),
        }),
        defineField({
          name: 'body',
          title: 'Message',
          type: 'text',
          rows: 4,
          validation: (rule) => rule.required(),
        }),
      ],
    }),
    defineField({
      name: 'stages',
      title: 'Status Messages',
      type: 'object',
      group: 'messages',
      description:
        'What applicants read on their status page at each stage. An applicant sees a stage only after an admin releases it, but the text here is public.',
      fields: STAGES.map(stageField),
    }),
    defineField({
      name: 'emails',
      title: 'Emails',
      type: 'object',
      group: 'emails',
      fields: [
        emailField(
          'received',
          'Application Received',
          'Sent when someone submits.',
        ),
        emailField(
          'update',
          'Status Update',
          'Sent when an admin releases a stage. Everyone gets the same email, so only say there is news on the portal. Never say what the news is.',
        ),
      ],
    }),
  ],
  orderings: [
    {
      name: 'newest',
      title: 'Newest first',
      by: [{ field: '_createdAt', direction: 'desc' }],
    },
  ],
  preview: {
    select: { title: 'title', opensAt: 'opensAt', closesAt: 'closesAt' },
    prepare({ title, opensAt, closesAt }) {
      const day = (value: string) =>
        new Date(value).toLocaleDateString('en-US', {
          dateStyle: 'medium',
          timeZone: 'America/Los_Angeles',
        });
      return {
        title: title ?? 'Application Cycle',
        subtitle: opensAt
          ? `${day(opensAt)} to ${closesAt ? day(closesAt) : 'no deadline'}`
          : 'No opening date',
      };
    },
  },
});
