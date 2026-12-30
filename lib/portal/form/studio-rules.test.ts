/**
 * Runs the Studio's own validation on application documents. Sanity checks
 * hidden fields too, so a rule that forgets the question type would stop an
 * officer from publishing over a setting they cannot see.
 */
import { createClient } from 'next-sanity';
import { createSchema, validateDocument } from 'sanity';
import { describe, expect, it } from 'vitest';

import { schemaTypes } from '@/sanity/schemas';
import {
  applicationCycleDoc,
  applicationPortalDoc,
} from '@/sanity/seed/application-content';

const schema = createSchema({ name: 'default', types: schemaTypes });

async function problems(document: object): Promise<string[]> {
  const markers = await validateDocument({
    document,
    workspace: {
      schema,
      getClient: () =>
        createClient({
          projectId: 'test',
          dataset: 'test',
          apiVersion: '2025-01-01',
          useCdn: false,
        }),
      i18n: { t: (key: string) => key, loadNamespaces: async () => {} },
    },
    getDocumentExists: async () => true,
  } as unknown as Parameters<typeof validateDocument>[0]);
  return markers.map((marker) => marker.message);
}

function withQuestion(question: object) {
  return {
    ...applicationCycleDoc,
    sections: [
      {
        _key: 's',
        _type: 'applicationSection',
        title: 'S',
        questions: [
          { _key: 'q', _type: 'applicationQuestion', label: 'Q', ...question },
        ],
      },
    ],
  };
}

describe('Studio validation', () => {
  it('accepts the seed', async () => {
    expect(await problems(applicationCycleDoc)).toEqual([]);
    expect(await problems(applicationPortalDoc)).toEqual([]);
  });

  it('ignores hidden settings left over from another type', async () => {
    const leftovers = {
      options: ['only one'],
      maxChoices: -1,
      minWords: 9,
      maxWords: 2,
      scale: { min: 5, max: 1 },
    };
    expect(
      await problems(withQuestion({ type: 'file', ...leftovers })),
    ).toEqual([]);
  });

  it.each([
    [{ type: 'ranking', options: ['A'] }, /at least two/],
    [{ type: 'dropdown' }, /at least two/],
    [{ type: 'dropdown', options: ['A', 'A '] }, /the same/],
    [{ type: 'singleChoice', options: ['A', 'B', ' '] }, /empty choice/],
    [
      { type: 'singleChoice', options: ['A', 'Other'], allowOther: true },
      /Remove the “Other” choice\. Add an “Other” Choice/,
    ],
    [
      { type: 'multiChoice', options: ['A', 'B'], maxChoices: 3 },
      /more than the number/,
    ],
    [{ type: 'longText', minWords: 5, maxWords: 2 }, /at least the minimum/],
    [{ type: 'shortText', minWords: 1.5 }, /whole number/],
    [{ type: 'longText', minWords: 10_000 }, /2000 words at most/],
    [{ type: 'scale' }, /lowest and highest/],
    [{ type: 'scale', scale: { min: 1, max: 4.5 } }, /whole numbers/],
    [{ type: 'scale', scale: { min: 3, max: 3 } }, /above the lowest/],
    [{ type: 'scale', scale: { min: 0, max: 100 } }, /at most 11/],
  ])('refuses %j', async (question, message) => {
    const found = await problems(withQuestion(question));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(message);
  });

  it('needs the close date after the open date', async () => {
    const dates = (opensAt: string, closesAt: string) =>
      problems({ ...applicationCycleDoc, opensAt, closesAt });
    const early = '2030-01-01T00:00:00.000Z';
    const late = '2030-01-02T00:00:00.000Z';
    expect(await dates(early, late)).toEqual([]);
    expect(await dates(late, early)).toEqual([
      'This must be after the opening time.',
    ]);
    expect(await dates(early, early)).toHaveLength(1);
  });
});
