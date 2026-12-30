import { expect, it } from 'vitest';

import type { Stage } from '@/lib/portal/types';

import type { ListItem } from '../_lib/list';
import { dropStale } from './use-selection';

const applicant = (id: string, stage: Stage) => ({ id, stage }) as ListItem;

it('drops a tick only when the stage changed or the applicant is gone', () => {
  const ann = applicant('ann', 'applied');
  const bob = applicant('bob', 'applied');
  const cal = applicant('cal', 'applied');
  const state = {
    ticks: new Map([ann, bob, cal].map((item) => [item.id, item])),
    dropped: [],
  };
  // Read again, and in another order.
  expect(dropStale(state, [{ ...cal }, { ...bob }, { ...ann }])).toBe(state);

  const next = dropStale(state, [ann, applicant('bob', 'rejected')]);
  expect([...next.ticks.keys()]).toEqual(['ann']);
  expect(next.dropped).toEqual([bob, cal]);
  // They are named until the officer has seen it.
  expect(dropStale(next, [ann])).toBe(next);
});
