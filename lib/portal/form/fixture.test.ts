import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { cycleState } from './cycle-state';
import { loadFixture } from './fixture';

beforeEach(() => {
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('PORTAL_URL', '');
});
afterEach(() => vi.unstubAllEnvs());

it.each(['upcoming', 'open', 'closed'])(
  'gives a %s cycle with questions',
  async (state) => {
    vi.stubEnv('PORTAL_FIXTURE', state);
    const cycle = (await loadFixture())?.cycle;
    expect(cycle && cycleState(cycle, new Date())).toBe(state);
    expect(
      cycle?.sections.flatMap((section) => section.questions),
    ).toHaveLength(13);
  },
);

it('is off by default, on Vercel and at a public address', async () => {
  vi.stubEnv('PORTAL_FIXTURE', '');
  expect(await loadFixture()).toBeNull();
  vi.stubEnv('PORTAL_FIXTURE', 'open');
  vi.stubEnv('VERCEL', '1');
  expect(await loadFixture()).toBeNull();
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('PORTAL_URL', 'https://apply.example.com');
  expect(await loadFixture()).toBeNull();
});
