import 'server-only';

import { isLocal } from '../env';
import type { Cycle } from '../types';
import type { Landing } from './defaults';
import { normalizeCycle, normalizeLanding } from './normalize';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days from now that applications open and close. */
const WINDOWS: Record<string, [opens: number, closes: number]> = {
  upcoming: [3, 10],
  open: [-1, 7],
  closed: [-10, -1],
};

/**
 * The seed content with made-up dates, for local work and Playwright:
 * PORTAL_FIXTURE=upcoming, open or closed. Null when it is off, and always
 * unless the portal runs at a localhost address.
 */
export async function loadFixture(): Promise<{
  landing: Landing;
  cycle: Cycle | null;
} | null> {
  const window = WINDOWS[process.env.PORTAL_FIXTURE ?? ''];
  if (!window || !isLocal()) return null;

  const { applicationCycleDoc, applicationPortalDoc } =
    await import('@/sanity/seed/application-content');
  const [opensAt, closesAt] = window.map((days) =>
    new Date(Date.now() + days * DAY_MS).toISOString(),
  );
  return {
    landing: normalizeLanding(applicationPortalDoc),
    cycle: normalizeCycle({ ...applicationCycleDoc, opensAt, closesAt }),
  };
}
