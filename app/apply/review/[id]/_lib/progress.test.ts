import { describe, expect, it } from 'vitest';

import { recordOf } from '@/lib/portal/record';
import {
  REVIEW_ROUNDS,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

import { countScored, findUnscored, idsByRound, nextAfter } from './progress';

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

const roundIds = idsByRound([
  item('a', 'applied'),
  item('b', 'applied', ['application']),
  // Scored in the round before, which says nothing about this one.
  item('c', 'coffeeChat', ['application']),
  item('d', 'accepted'),
]);

describe('idsByRound', () => {
  it('puts ids in the round of their stage, and leaves out decisions', () => {
    expect(roundIds).toEqual({
      application: { scored: ['b'], unscored: ['a'] },
      coffeeChat: { scored: [], unscored: ['c'] },
      finalRound: { scored: [], unscored: [] },
    });
  });
});

describe('findUnscored', () => {
  it('leaves out what this tab scored in that same round', () => {
    expect(findUnscored(roundIds, () => false)).toEqual(['a', 'c']);
    expect(findUnscored(roundIds, (id) => id === 'a')).toEqual(['c']);
    expect(
      findUnscored(roundIds, (_, round) => round === 'finalRound'),
    ).toEqual(['a', 'c']);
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

describe('countScored', () => {
  it('counts the listed applicants who have a round to score', () => {
    const count = (order: string[], unscored: string[]) =>
      countScored(order, roundIds, unscored);
    expect(count(['a', 'b', 'c', 'd'], ['a', 'c'])).toEqual({
      scored: 1,
      total: 3,
    });
    expect(count(['a', 'b'], ['c'])).toEqual({ scored: 2, total: 2 });
    expect(count([], [])).toEqual({ scored: 0, total: 0 });
  });
});
