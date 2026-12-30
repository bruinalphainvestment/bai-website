import { expect, test } from 'vitest';

import { safePath } from './safe-path';

const ORIGIN = 'https://www.bruinalphainvestment.com';

test('keeps a path on this site', () => {
  expect(safePath('/events?past=1#top', ORIGIN)).toBe('/events?past=1#top');
});

test.each([
  '//evil.com',
  '/\\evil.com',
  '/\t/evil.com',
  'https://evil.com',
  'evil',
  '',
])('never leaves this site: %j', (path) =>
  expect(safePath(path, ORIGIN)).toBe('/'),
);
