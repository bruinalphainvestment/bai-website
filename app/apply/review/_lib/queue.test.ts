import { describe, expect, it } from 'vitest';

import { recordOf } from '@/lib/portal/record';
import {
  REVIEW_ROUNDS,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

import { isUnscored, progressOf, roundFor, shownRound } from './queue';

/** An applicant whom this officer has scored in these rounds. */
const applicant = (stage: Stage, ...scored: ReviewRound[]) => ({
  stage,
  rounds: recordOf(REVIEW_ROUNDS, (round) => ({
    myScore: scored.includes(round) ? 4 : null,
    scores: 2,
    average: null,
    isHidden: !scored.includes(round),
  })),
});

describe('roundFor', () => {
  it.each([
    ['applied', 'application'],
    ['coffeeChat', 'coffeeChat'],
    ['finalRound', 'finalRound'],
    ['accepted', null],
    ['waitlisted', null],
    ['rejected', null],
  ] as const)('%s is reviewed in %s', (stage, round) => {
    expect(roundFor(stage)).toBe(round);
  });
});

describe('isUnscored', () => {
  it('counts only the round of the stage', () => {
    expect(isUnscored(applicant('applied'))).toBe(true);
    expect(isUnscored(applicant('applied', 'application'))).toBe(false);
    expect(isUnscored(applicant('coffeeChat', 'application'))).toBe(true);
    expect(isUnscored(applicant('coffeeChat', 'coffeeChat'))).toBe(false);
  });

  it('leaves out applicants with a decision', () => {
    for (const stage of ['accepted', 'waitlisted', 'rejected'] as const) {
      expect(isUnscored(applicant(stage))).toBe(false);
    }
  });
});

describe('shownRound', () => {
  it('is the round of the stage, scored or not', () => {
    expect(shownRound(applicant('coffeeChat', 'application'))).toBe(
      'coffeeChat',
    );
  });

  it('is the last round with scores once there is a decision', () => {
    const { rounds } = applicant('rejected');
    const none = { ...rounds.application, scores: 0 };
    const decided = (scored: ReviewRound[]) => ({
      stage: 'rejected' as const,
      rounds: recordOf(REVIEW_ROUNDS, (round) =>
        scored.includes(round) ? rounds[round] : none,
      ),
    });
    expect(shownRound(decided(['application', 'coffeeChat']))).toBe(
      'coffeeChat',
    );
    expect(shownRound(decided(['application']))).toBe('application');
    expect(shownRound(decided([]))).toBe('application');
  });
});

describe('progressOf', () => {
  it('counts each applicant in the round of their stage, until a decision', () => {
    expect(
      progressOf([
        applicant('applied', 'application'),
        applicant('applied'),
        applicant('coffeeChat', 'application'),
        applicant('finalRound', 'finalRound'),
        applicant('accepted', 'finalRound'),
        applicant('rejected'),
      ]),
    ).toEqual({ scored: 2, total: 4 });
    expect(progressOf([applicant('rejected')])).toEqual({
      scored: 0,
      total: 0,
    });
  });
});
