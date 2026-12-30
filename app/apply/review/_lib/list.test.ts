import { expect, it } from 'vitest';

import {
  filtersToSearch,
  parseFilters,
  queryFromHash,
  queryToHash,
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
