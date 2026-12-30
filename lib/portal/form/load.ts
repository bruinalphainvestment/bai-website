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
 * it for the next. Anything that acts on the dates reads `fresh`, on its own or
 * shared. Published content only.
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

async function fetchCycle(id: string, isFresh: boolean): Promise<Cycle | null> {
  const cycle = await portalClient.fetch(
    applicationCycleQuery,
    { id },
    isFresh ? { cache: 'no-store' } : FETCH_OPTIONS,
  );
  return normalizeCycle(stegaClean(cycle));
}

/** How old a shared read may be, counted from when it was asked for. */
const SHARED_MS = 15_000;

type SharedRead = { startedAt: number; cycle: Promise<Cycle | null> };

// On globalThis because Next can load this module more than once per process.
const holder = globalThis as typeof globalThis & {
  __portalCycleReads?: Map<string, SharedRead>;
};

/** One read for everybody who asks within 15 seconds, also while it is under way. */
function shareCycle(id: string): Promise<Cycle | null> {
  const reads = (holder.__portalCycleReads ??= new Map());
  const now = Date.now();
  for (const [key, { startedAt }] of reads) {
    if (now - startedAt >= SHARED_MS) reads.delete(key);
  }
  const shared = reads.get(id);
  if (shared) return shared.cycle;

  const read = { startedAt: now, cycle: fetchCycle(id, true) };
  reads.set(id, read);
  // Those who are waiting get the error; whoever comes next tries again.
  read.cycle.catch(() => {
    if (reads.get(id) === read) reads.delete(id);
  });
  return read.cycle;
}

/**
 * One published cycle, current or past. Null when it does not exist; throws like
 * `loadPortal`. Sanity's free plan counts every fresh read, so what happens as
 * often as a save asks for a `shared` one. `fresh: true` is for what must have
 * the words of this very moment, such as sending emails.
 */
export async function loadCycle(
  id: string,
  { fresh = false }: { fresh?: boolean | 'shared' } = {},
): Promise<Cycle | null> {
  const fixture = await loadFixture();
  if (fixture) return fixture.cycle?.id === id ? fixture.cycle : null;
  return fresh === 'shared' ? shareCycle(id) : fetchCycle(id, fresh);
}
