import type { Cycle, CycleState } from '../types';

/** Open when `opensAt <= now < closesAt`. No close date means no deadline. */
export function cycleState(
  cycle: Pick<Cycle, 'opensAt' | 'closesAt'>,
  now: Date,
): CycleState {
  const time = now.getTime();
  if (!cycle.opensAt || !(Date.parse(cycle.opensAt) <= time)) return 'upcoming';
  if (cycle.closesAt && !(time < Date.parse(cycle.closesAt))) return 'closed';
  return 'open';
}
