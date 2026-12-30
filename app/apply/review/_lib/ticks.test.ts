import { expect, it } from 'vitest';

import type { Stage } from '@/lib/portal/types';

import { dropStale, NO_TICKS, withTicks } from './ticks';

const applicant = (id: string, stage: Stage) => ({ id, stage });

it('drops a tick only when the stage changed or the applicant is gone', () => {
  const ann = applicant('ann', 'applied');
  const bob = applicant('bob', 'applied');
  const cal = applicant('cal', 'applied');
  const ticks = withTicks(NO_TICKS, [ann, bob, cal], true);
  // Read again, and in another order.
  expect(dropStale(ticks, [{ ...cal }, { ...bob }, { ...ann }])).toBe(ticks);

  const next = dropStale(ticks, [ann, applicant('bob', 'rejected')]);
  expect([...next.ticked.keys()]).toEqual(['ann']);
  expect(next.dropped).toEqual([bob, cal]);
  // They are named until the officer has seen it.
  expect(dropStale(next, [ann])).toBe(next);
  // Or ticked them again.
  const again = withTicks(next, [applicant('bob', 'rejected')], true);
  expect(again.dropped).toEqual([cal]);
});
