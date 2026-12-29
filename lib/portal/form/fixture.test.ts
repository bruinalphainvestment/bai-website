import { afterEach, expect, it, vi } from 'vitest';

import { cycleState } from './cycle-state';
import { loadFixture } from './fixture';

afterEach(() => vi.unstubAllEnvs());

it.each(['upcoming', 'open', 'closed'])('gives a %s cycle with questions', async (state) => {
  vi.stubEnv('PORTAL_FIXTURE', state);
  vi.stubEnv('VERCEL', '');
  const cycle = (await loadFixture())?.cycle;
  expect(cycle && cycleState(cycle, new Date())).toBe(state);
  expect(cycle?.sections.flatMap((section) => section.questions)).toHaveLength(13);
});

it('is off by default and on Vercel', async () => {
  vi.stubEnv('PORTAL_FIXTURE', '');
  expect(await loadFixture()).toBeNull();
  vi.stubEnv('PORTAL_FIXTURE', 'open');
  vi.stubEnv('VERCEL', '1');
  expect(await loadFixture()).toBeNull();
});
