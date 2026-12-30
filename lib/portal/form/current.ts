import 'server-only';

import type { Cycle } from '../types';
import { DEFAULT_LANDING } from './defaults';
import { loadCycle, loadPortal } from './load';

/**
 * The current cycle, for what acts on its dates, questions or words. Which cycle
 * that is comes from the cached portal page. By default its dates and questions
 * are at most 15 seconds old. Every save asks, so those reads are shared; what
 * sends emails asks for a `fresh` read of its own.
 */
export async function loadCurrentCycle({
  fresh = 'shared',
}: { fresh?: true | 'shared' } = {}): Promise<Cycle | null> {
  const { cycle } = await loadPortal();
  return cycle && loadCycle(cycle.id, { fresh });
}

/** For what must work even when Sanity can't be read. */
export async function loadContactEmail(): Promise<string> {
  try {
    return (await loadPortal()).landing.contactEmail;
  } catch {
    return DEFAULT_LANDING.contactEmail;
  }
}
