import { expect, it } from 'vitest';

import { analyticsUrl } from './analytics';

const PORTAL = 'https://apply.bruinalphainvestment.com';
const SITE = 'https://www.bruinalphainvestment.com';

it.each([
  [`${PORTAL}/review`, null],
  [`${PORTAL}/review?q=joe@g.ucla.edu`, null],
  [`${PORTAL}/review/7f0c?stage=applied`, null],
  [`${PORTAL}/?signin=failed&error=x`, `${PORTAL}/`],
  [`${PORTAL}/form#resume`, `${PORTAL}/form`],
  [`${SITE}/join?utm_source=flyer`, `${SITE}/join?utm_source=flyer`],
  ['not a url', null],
])('%s is recorded as %s', (url, recorded) => {
  expect(analyticsUrl(url)).toBe(recorded);
});
