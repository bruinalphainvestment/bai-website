import { isPortalHost } from './routing';

/**
 * What analytics may record as the address of a page; null for nothing. On the
 * applicant portal a query can hold a name someone searched for, and the review
 * pages are about one person each. The main site's addresses are untouched.
 */
export function analyticsUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!isPortalHost(parsed.host)) return url;
  return /^\/review(\/|$)/.test(parsed.pathname)
    ? null
    : parsed.origin + parsed.pathname;
}
