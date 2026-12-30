import { describe, expect, it } from 'vitest';

import { recordOf } from '@/lib/portal/record';
import { REVIEW_ROUNDS, type Stage } from '@/lib/portal/types';

import { parseFilters } from './address';
import { nextUnscored, selectItems, type ListItem } from './list';

/** In the round of their stage: `mine` is this officer's score, if any. */
function applicant(
  name: string,
  stage: Stage,
  mine: number | null,
  average: number | null = mine,
): ListItem {
  const round = {
    myScore: mine,
    scores: mine === null ? 0 : 1,
    average,
    isHidden: false,
  };
  return {
    id: name.toLowerCase(),
    name,
    email: `${name.toLowerCase()}@example.com`,
    facts: '',
    submittedAt: '2027-01-04T00:00:00.000Z',
    stage,
    releasedStage: 'applied',
    receivedEmail: null,
    updateEmail: null,
    rounds: recordOf(REVIEW_ROUNDS, () => round),
  };
}

const filters = (address: string) => parseFilters(new URLSearchParams(address));

it('sorts by my score and by the average, with none at the end', () => {
  const items = [
    applicant('Ann', 'applied', null),
    applicant('Bob', 'applied', 2, 4.5),
    applicant('Cal', 'coffeeChat', 5, 3),
  ];
  const order = (address: string) =>
    selectItems(items, filters(address)).map(({ name }) => name);
  expect(order('sort=myScore')).toEqual(['Cal', 'Bob', 'Ann']);
  expect(order('sort=average')).toEqual(['Bob', 'Cal', 'Ann']);
});

describe('the next applicant to score', () => {
  const items = [
    applicant('Ann', 'applied', 4),
    applicant('Bob', 'applied', null),
    applicant('Cal', 'coffeeChat', 3),
    applicant('Dee', 'rejected', null),
  ];

  it('is the first in the order shown, which goes along', () => {
    expect(nextUnscored(items, filters('sort=name'))).toEqual({
      id: 'bob',
      round: 'application',
      search: '?sort=name',
      ids: ['ann', 'bob', 'cal', 'dee'],
    });
    expect(nextUnscored(items, filters('sort=name'), 'bo')).toEqual({
      id: 'bob',
      round: 'application',
      search: '?sort=name#q=bo',
      ids: ['bob'],
    });
  });

  it('comes from the whole list when the one shown has none', () => {
    expect(
      nextUnscored(items, filters('stage=coffeeChat&sort=name'), 'cal'),
    ).toEqual({
      id: 'bob',
      round: 'application',
      search: '?sort=name',
      ids: ['ann', 'bob', 'cal', 'dee'],
    });
  });

  it('is nobody once everyone without a decision is scored', () => {
    expect(
      nextUnscored(
        items.filter(({ id }) => id !== 'bob'),
        filters(''),
      ),
    ).toBeNull();
  });
});
