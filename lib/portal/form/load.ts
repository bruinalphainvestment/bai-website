import 'server-only';

import { stegaClean } from 'next-sanity';

import { client } from '@/sanity/lib/client';
import {
  applicationCycleQuery,
  applicationPortalQuery,
} from '@/sanity/lib/queries';

import type { Cycle } from '../types';
import type { Landing } from './defaults';
import { loadFixture } from './fixture';
import { normalizeCycle, normalizeLanding } from './normalize';

export type { Landing } from './defaults';

/**
 * The site's `sanityFetch` caches until a webhook or live event arrives, and
 * takes no `revalidate` of its own. Dates decide who may submit, so these reads
 * use the client directly: the webhook refreshes them at once, and without
 * it, the first page view after a minute still gets the old copy and refreshes
 * it for the next. Anything that acts on the dates reads `fresh`. Published
 * content only.
 */
const portalClient = client.withConfig({
  useCdn: false,
  perspective: 'published',
  stega: false,
});

const FETCH_OPTIONS = {
  next: { revalidate: 60, tags: ['applicationPortal', 'applicationCycle'] },
};

/**
 * The landing copy and the cycle the officers chose, if any. Throws when Sanity
 * cannot be reached, so an outage never looks like "no applications".
 */
export async function loadPortal(): Promise<{
  landing: Landing;
  cycle: Cycle | null;
}> {
  const fixture = await loadFixture();
  if (fixture) return fixture;

  const portal = stegaClean(
    await portalClient.fetch(applicationPortalQuery, {}, FETCH_OPTIONS),
  );
  return {
    landing: normalizeLanding(portal),
    cycle: normalizeCycle(portal?.currentCycle),
  };
}

/** One published cycle, current or past. Null when it does not exist; throws like `loadPortal`. */
export async function loadCycle(
  id: string,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<Cycle | null> {
  const fixture = await loadFixture();
  if (fixture) return fixture.cycle?.id === id ? fixture.cycle : null;

  const cycle = await portalClient.fetch(
    applicationCycleQuery,
    { id },
    fresh ? { cache: 'no-store' } : FETCH_OPTIONS,
  );
  return normalizeCycle(stegaClean(cycle));
}
