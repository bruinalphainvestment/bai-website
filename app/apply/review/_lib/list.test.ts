import { describe, expect, it } from 'vitest';

import { recordOf } from '@/lib/portal/record';
import { REVIEW_ROUNDS, type Stage } from '@/lib/portal/types';

import {
  filtersToSearch,
  nextUnscored,
  parseFilters,
  queryFromHash,
  queryToHash,
  queueHref,
  selectItems,
  type ListItem,
} from './list';

it.each(['Ann Lee', 'ann+test@g.ucla.edu', 'A&B #1 = 100%', 'Zoë 李'])(
  'keeps %j whole in the part of an address that is not sent',
  (query) => {
    const address = new URL(
      `https://apply.example.com/review?sort=name${queryToHash(query)}`,
    );
    expect(address.search).toBe('?sort=name');
    expect(queryFromHash(address.hash)).toBe(query);
    // As Next writes it for a page it has cached.
    expect(queryFromHash(address.hash + address.hash)).toBe(query);
  },
);

it('has no hash without a search, and no search in an unrelated hash', () => {
  expect(queryToHash('  ')).toBe('');
  expect(queryFromHash('')).toBe('');
  expect(queryFromHash('#main-content')).toBe('');
});

it('drops a searched name from an old address', () => {
  const filters = parseFilters(new URLSearchParams('q=ann&stage=applied'));
  expect(filtersToSearch(filters)).toBe('?stage=applied');
});

it.each([
  ['sort=application', '?sort=average'],
  ['sort=coffeeChat', '?sort=average'],
  ['sort=nonsense', ''],
  ['todo=finalRound&sort=name', '?unscored=1&sort=name'],
  ['unscored=1&sort=myScore', '?unscored=1&sort=myScore'],
])('reads the address %s', (address, search) => {
  expect(filtersToSearch(parseFilters(new URLSearchParams(address)))).toBe(
    search,
  );
});

it('names the round in the address of the next applicant', () => {
  expect(queueHref('id', 'application', '')).toBe(
    '/review/id?round=application',
  );
  const search = `?stage=applied${queryToHash('A&B #1')}`;
  const address = new URL(
    queueHref('id', 'coffeeChat', search),
    'https://apply.example.com',
  );
  expect(address.search).toBe('?stage=applied&round=coffeeChat');
  expect(queryFromHash(address.hash)).toBe('A&B #1');
});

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
