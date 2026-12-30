import { describe, expect, it } from 'vitest';

import { recordOf } from '@/lib/portal/record';
import {
  REVIEW_ROUNDS,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

import {
  isScoredHere,
  nextAfter,
  readQueue,
  unscoredByRound,
} from './progress';

function item(id: string, stage: Stage, scoredIn: ReviewRound[] = []) {
  return {
    id,
    stage,
    rounds: recordOf(REVIEW_ROUNDS, (round) => ({
      myScore: scoredIn.includes(round) ? 4 : null,
      scores: 3,
      average: 2.5,
      isHidden: false,
    })),
  };
}

describe('unscoredByRound', () => {
  it('puts ids in the round of their stage, and leaves out decisions', () => {
    expect(
      unscoredByRound([
        item('a', 'applied'),
        item('b', 'applied', ['application']),
        // Scored in the round before, which says nothing about this one.
        item('c', 'coffeeChat', ['application']),
        item('d', 'accepted'),
      ]),
    ).toEqual({ application: ['a'], coffeeChat: ['c'], finalRound: [] });
  });
});

describe('readQueue', () => {
  const ids = ['ann', 'bob', 'cal', 'dee', 'eve'];
  const stages: Record<string, Stage> = {
    ann: 'applied',
    bob: 'coffeeChat',
    cal: 'applied',
    dee: 'finalRound',
    eve: 'coffeeChat',
  };
  /** The queue on someone's page, with these scores in this tab. */
  const read = (
    id: string,
    round: ReviewRound | null,
    {
      moved = {},
      scored = [],
      isOneRound = false,
    }: {
      moved?: Record<string, Stage>;
      scored?: string[];
      isOneRound?: boolean;
    } = {},
  ) =>
    readQueue(
      { id, ids, round, isOneRound },
      unscoredByRound(
        ids.map((one) => item(one, moved[one] ?? stages[one] ?? 'applied')),
      ),
      (one, inRound) => scored.includes(`${one} ${inRound}`),
    );

  it('stays in the round, past applicants in another one', () => {
    expect(read('ann', 'application')).toEqual({
      next: { id: 'cal', round: 'application' },
      left: 2,
    });
    // From the end of the list it goes on at the start.
    expect(read('cal', 'application').next?.id).toBe('ann');
  });

  it('leaves out whoever was moved, and does not queue them again', () => {
    // Someone else moved Cal.
    expect(
      read('ann', 'application', {
        moved: { cal: 'coffeeChat' },
        isOneRound: true,
      }),
    ).toEqual({ next: null, left: 1 });
    // The officer scored Ann and then moved her.
    expect(
      read('ann', 'application', {
        moved: { ann: 'coffeeChat' },
        scored: ['ann application'],
      }),
    ).toEqual({ next: { id: 'cal', round: 'application' }, left: 1 });
  });

  it('counts a score in this tab only for its own round', () => {
    expect(read('ann', 'application', { scored: ['cal coffeeChat'] })).toEqual({
      next: { id: 'cal', round: 'application' },
      left: 2,
    });
  });

  it('goes on to the next round with someone left, and then to the first', () => {
    const scored = ['ann application', 'cal application'];
    expect(read('cal', 'application', { scored })).toEqual({
      next: { id: 'eve', round: 'coffeeChat' },
      left: 0,
    });
    scored.push('bob coffeeChat', 'eve coffeeChat');
    expect(read('cal', 'application', { scored }).next).toEqual({
      id: 'dee',
      round: 'finalRound',
    });
    expect(
      read('dee', 'finalRound', { scored: ['dee finalRound'] }).next,
    ).toEqual({ id: 'ann', round: 'application' });
    scored.push('dee finalRound');
    expect(read('dee', 'finalRound', { scored })).toEqual({
      next: null,
      left: 0,
    });
  });

  it('ends with the round when the list has one stage', () => {
    expect(
      read('cal', 'application', {
        scored: ['ann application', 'cal application'],
        isOneRound: true,
      }),
    ).toEqual({ next: null, left: 0 });
  });

  it('starts with the first round from an applicant with a decision', () => {
    const moved = { ann: 'rejected' } as const;
    expect(read('ann', null, { moved })).toEqual({
      next: { id: 'cal', round: 'application' },
      left: 0,
    });
    expect(read('ann', null, { moved, isOneRound: true }).next).toBeNull();
  });
});

describe('isScoredHere', () => {
  const readAt = '2027-01-11T12:00:00.000Z';
  const local = (
    status: 'saved' | 'saving' | 'unsaved' | 'failed',
    savedAt: string | null,
    score: number | null = 4,
  ) => ({ status, savedAt, score });
  const before = '2027-01-11T11:00:00.000Z';
  const after = '2027-01-11T12:00:01.000Z';

  it('trusts a stored score only until newer ids are here', () => {
    expect(isScoredHere(local('saved', after), readAt)).toBe(true);
    expect(isScoredHere(local('saved', before), readAt)).toBe(false);
    // Stored while the ids were being read, so they may lack it.
    expect(
      isScoredHere(local('saved', '2027-01-11T11:59:59.900Z'), readAt),
    ).toBe(true);
  });

  it('always counts a score that is not stored yet', () => {
    for (const status of ['saving', 'unsaved', 'failed'] as const) {
      expect(isScoredHere(local(status, before), readAt)).toBe(true);
      expect(isScoredHere(local(status, null), readAt)).toBe(true);
    }
  });

  it('counts nothing without a score', () => {
    expect(isScoredHere(null, readAt)).toBe(false);
    expect(isScoredHere(local('saved', after, null), readAt)).toBe(false);
  });
});

describe('nextAfter', () => {
  const order = ['a', 'b', 'c', 'd'];

  it('goes on in the order of the list, then from its start', () => {
    expect(nextAfter(order, ['c', 'a'], 'a')).toBe('c');
    expect(nextAfter(order, ['a', 'c'], 'c')).toBe('a');
    expect(nextAfter(order, ['a', 'b'], 'd')).toBe('a');
  });

  it('is null when only this applicant, or one outside the list, is left', () => {
    expect(nextAfter(order, ['b'], 'b')).toBeNull();
    expect(nextAfter(order, ['z'], 'b')).toBeNull();
    expect(nextAfter([], ['a'], 'b')).toBeNull();
  });
});
