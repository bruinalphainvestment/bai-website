import { defineArrayMember, defineField, defineType } from 'sanity';

import { DEFAULT_LANDING } from '../../lib/portal/form/defaults';

export const applicationPortal = defineType({
  name: 'applicationPortal',
  title: 'Application Portal',
  type: 'document',
  fields: [
    defineField({
      name: 'currentCycle',
      title: 'Current Cycle',
      type: 'reference',
      to: [{ type: 'applicationCycle' }],
      description:
        'The cycle applicants see at apply.bruinalphainvestment.com. Publish the cycle first. Changing or clearing this hides everyone’s results for the old cycle, so wait until applicants have read theirs. Everything on this page and in every cycle is public, so never put applicant names or private links here.',
    }),
    defineField({
      name: 'heading',
      title: 'Heading',
      type: 'string',
      initialValue: DEFAULT_LANDING.heading,
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'subheading',
      title: 'Subheading',
      type: 'text',
      rows: 3,
    }),
    defineField({
      name: 'steps',
      title: 'Steps',
      type: 'array',
      description: 'How the process works, in order.',
      validation: (rule) => rule.max(8),
      of: [
        defineArrayMember({
          type: 'object',
          name: 'portalStep',
          title: 'Step',
          fields: [
            defineField({
              name: 'title',
              title: 'Title',
              type: 'string',
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'body',
              title: 'Body',
              type: 'text',
              rows: 3,
            }),
          ],
          preview: {
            select: { title: 'title', subtitle: 'body' },
            prepare({ title, subtitle }) {
              return { title: title ?? 'Step', subtitle };
            },
          },
        }),
      ],
    }),
    defineField({
      name: 'signInHelp',
      title: 'Sign-in Help',
      type: 'text',
      rows: 2,
      description: 'Small text next to the sign-in button.',
    }),
    defineField({
      name: 'upcomingMessage',
      title: 'Message Before Opening',
      type: 'text',
      rows: 2,
      description:
        'Shown before the current cycle opens, and when no cycle is chosen.',
      initialValue: DEFAULT_LANDING.upcomingMessage,
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'closedMessage',
      title: 'Message After Closing',
      type: 'text',
      rows: 2,
      initialValue: DEFAULT_LANDING.closedMessage,
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'contactEmail',
      title: 'Contact Email',
      type: 'string',
      description:
        'Where applicants send questions. A club address, not a personal one.',
      initialValue: DEFAULT_LANDING.contactEmail,
      validation: (rule) => rule.required().email(),
    }),
  ],
  preview: {
    select: { cycle: 'currentCycle.title' },
    prepare({ cycle }) {
      return {
        title: 'Application Portal',
        subtitle: cycle ? `Current cycle: ${cycle}` : 'No current cycle',
      };
    },
  },
});
