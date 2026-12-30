import { expect, it } from 'vitest';

import { roundFor } from './stages';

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
