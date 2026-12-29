/**
 * Which host serves what. Pure, so the whole table is unit tested; the
 * middleware only turns the decision into a response. This is routing, not
 * security: every page and handler checks access itself.
 */

export const DEFAULT_PORTAL_URL = 'https://apply.bruinalphainvestment.com';
export const DEFAULT_SITE_URL = 'https://www.bruinalphainvestment.com';

export type RouteInput = {
  /** The `Host` header, port included. Never `x-forwarded-host`: a client can set it. */
  host: string;
  pathname: string;
  /** Query string with its `?`, or an empty string. */
  search: string;
  /** Origins used off this machine. Local hosts map to each other instead. */
  portalUrl?: string;
  siteUrl?: string;
};

export type RouteDecision =
  /** Serve the path as it is. */
  | { type: 'next'; noindex: boolean }
  /** Serve another path under the same URL. */
  | { type: 'rewrite'; pathname: string; noindex: boolean }
  | { type: 'redirect'; url: string }
  | { type: 'notFound' };

function splitHost(host: string): { hostname: string; port: string } {
  const [hostname = '', port = ''] = host.toLowerCase().split(':', 2);
  return { hostname, port: /^\d+$/.test(port) ? `:${port}` : '' };
}

export function isPortalHost(host: string): boolean {
  return splitHost(host).hostname.startsWith('apply.');
}

/** `/apply` and `/apply/x`, but not `/application`. */
function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Drops the `/apply` prefix, and any extra slash that could read as another host. */
function withoutPrefix(pathname: string): string {
  return `/${pathname.slice('/apply'.length).replace(/^[/\\]+/, '')}`;
}

function origin(url: string): string {
  return new URL(url).origin;
}

export function routeRequest({
  host,
  pathname,
  search,
  portalUrl = DEFAULT_PORTAL_URL,
  siteUrl = DEFAULT_SITE_URL,
}: RouteInput): RouteDecision {
  const { hostname, port } = splitHost(host);

  if (!isPortalHost(host)) {
    if (isUnder(pathname, '/apply')) {
      const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
      const target = isLocal
        ? `http://apply.localhost${port}`
        : origin(portalUrl);
      return {
        type: 'redirect',
        url: `${target}${withoutPrefix(pathname)}${search}`,
      };
    }
    if (isUnder(pathname, '/api/auth') || isUnder(pathname, '/api/portal')) {
      return { type: 'notFound' };
    }
    return {
      type: 'next',
      noindex: pathname.startsWith('/studio') || pathname.startsWith('/api'),
    };
  }

  if (isUnder(pathname, '/studio')) {
    // Locally Next takes both hosts for one and would drop the host from the
    // redirect, which then loops. The Studio works on either.
    return hostname === 'apply.localhost'
      ? { type: 'next', noindex: true }
      : {
          type: 'redirect',
          url: `${origin(siteUrl)}${pathname}${search}`,
        };
  }

  // Links inside the portal have no prefix; one that does gets the short URL.
  if (isUnder(pathname, '/apply')) {
    return { type: 'redirect', url: `${withoutPrefix(pathname)}${search}` };
  }

  const isAsset =
    ['/api', '/_next', '/_vercel', '/brand'].some((prefix) =>
      isUnder(pathname, prefix),
    ) || /\.[a-z0-9]+$/i.test(pathname);
  if (isAsset) return { type: 'next', noindex: true };

  return {
    type: 'rewrite',
    pathname: pathname === '/' ? '/apply' : `/apply${pathname}`,
    noindex: pathname !== '/',
  };
}
