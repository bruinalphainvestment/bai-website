import { describe, expect, it } from 'vitest';

import type { EmailStatus } from '@/lib/portal/db/schema';

import { findUndelivered } from './emails';
import type { ListItem } from './list';

function item(
  id: string,
  received: EmailStatus | null,
  update: EmailStatus | null,
): ListItem {
  const email = (status: EmailStatus | null) =>
    status && { id: `${id}-email`, status };
  const round = { myScore: null, scores: 0, average: null, isHidden: false };
  return {
    id,
    name: `Name ${id}`,
    email: `${id}@example.com`,
    facts: '',
    submittedAt: '2027-01-04T00:00:00.000Z',
    stage: 'applied',
    releasedStage: null,
    receivedEmail: email(received),
    updateEmail: email(update),
    rounds: { application: round, coffeeChat: round, finalRound: round },
  };
}

describe('emails that did not go out', () => {
  it('counts both kinds, and every email of one applicant', () => {
    expect(
      findUndelivered([
        item('a', 'sent', null),
        item('b', 'skipped', null),
        item('c', 'failed', 'skipped'),
        item('d', 'queued', 'sending'),
        item('e', null, 'queued'),
      ]),
    ).toEqual({ sending: 3, notSent: 3, unknown: [] });
  });

  it('names an applicant once, whichever email may have arrived', () => {
    expect(
      findUndelivered([
        item('a', 'unknown', 'unknown'),
        item('b', 'sent', 'unknown'),
        item('c', 'unknown', 'failed'),
      ]),
    ).toEqual({
      sending: 0,
      notSent: 1,
      unknown: ['a', 'b', 'c'].map((id) => ({ id, name: `Name ${id}` })),
    });
  });
});
