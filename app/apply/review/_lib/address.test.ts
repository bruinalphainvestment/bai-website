import { expect, it } from 'vitest';

import {
  filtersToSearch,
  parseFilters,
  queryFromHash,
  queryToHash,
  applicantHref,
} from './address';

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

it('names the round in the address of an applicant', () => {
  expect(applicantHref('id', 'application', '')).toBe(
    '/review/id?round=application',
  );
  const search = `?stage=applied${queryToHash('A&B #1')}`;
  const address = new URL(
    applicantHref('id', 'coffeeChat', search),
    'https://apply.example.com',
  );
  expect(address.search).toBe('?stage=applied&round=coffeeChat');
  expect(queryFromHash(address.hash)).toBe('A&B #1');
  expect(applicantHref('id', null, search)).toBe(`/review/id${search}`);
});
