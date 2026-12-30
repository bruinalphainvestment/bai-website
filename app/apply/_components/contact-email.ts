import { DEFAULT_LANDING } from '@/lib/portal/form/defaults';
import { loadPortal } from '@/lib/portal/form/load';

/** For pages that must work even when Sanity can't be read. */
export async function loadContactEmail(): Promise<string> {
  try {
    return (await loadPortal()).landing.contactEmail;
  } catch {
    return DEFAULT_LANDING.contactEmail;
  }
}
