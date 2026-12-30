'use client';

import { useState } from 'react';

import type { Stage } from '@/lib/portal/types';

import { dropStale, NO_TICKS, type Ticks } from '../_lib/ticks';

/** Ticks among `items`, which are everyone the page knows, on screen or not. */
export function useTicks<Item extends { id: string; stage: Stage }>(
  items: Item[],
): [Ticks<Item>, React.Dispatch<React.SetStateAction<Ticks<Item>>>] {
  const [stored, setTicks] = useState<Ticks<Item>>(NO_TICKS);
  const ticks = dropStale(stored, items);
  if (ticks !== stored) setTicks(ticks);
  return [ticks, setTicks];
}
