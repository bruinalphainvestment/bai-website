import { describe, expect, it } from 'vitest';

import { cycleState } from './cycle-state';

const opensAt = '2030-01-07T08:00:00.000Z';
const closesAt = '2030-01-14T08:00:00.000Z';
const at = (iso: string) => new Date(iso);

describe('cycleState', () => {
  it('opens at opensAt exactly and closes at closesAt exactly', () => {
    const cycle = { opensAt, closesAt };
    expect(cycleState(cycle, at('2030-01-07T07:59:59.999Z'))).toBe('upcoming');
    expect(cycleState(cycle, at(opensAt))).toBe('open');
    expect(cycleState(cycle, at('2030-01-14T07:59:59.999Z'))).toBe('open');
    expect(cycleState(cycle, at(closesAt))).toBe('closed');
  });

  it('is upcoming without an opening date, even past the close date', () => {
    expect(cycleState({ opensAt: null, closesAt: null }, at(closesAt))).toBe(
      'upcoming',
    );
    expect(cycleState({ opensAt: null, closesAt }, at(closesAt))).toBe(
      'upcoming',
    );
  });

  it('stays open without a close date', () => {
    expect(
      cycleState({ opensAt, closesAt: null }, at('2099-01-01T00:00:00Z')),
    ).toBe('open');
  });

  it('never opens on a date it cannot read', () => {
    expect(cycleState({ opensAt: 'soon', closesAt }, at(opensAt))).toBe(
      'upcoming',
    );
    expect(cycleState({ opensAt, closesAt: 'later' }, at(opensAt))).toBe(
      'closed',
    );
  });
});
