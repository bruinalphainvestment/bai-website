import { unstable_cache } from 'next/cache';
import { NextResponse, type NextRequest } from 'next/server';

import { routeRequest } from '@/lib/portal/routing';
import { client } from '@/sanity/lib/client';
import { committeeRedirectMapQuery } from '@/sanity/lib/queries';
import type { CommitteeRedirectMapQueryResult } from '@/sanity/types/generated';

const loadRedirectMap = unstable_cache(
  async (): Promise<Record<string, string>> => {
    if (process.env.NEXT_PUBLIC_USE_SANITY !== 'true') return {};
    try {
      const rows = await client
        .withConfig({ apiVersion: '2025-01-01', useCdn: false })
        .fetch<CommitteeRedirectMapQueryResult>(committeeRedirectMapQuery);
      const map: Record<string, string> = {};
      for (const row of rows) {
        if (!row.slug) continue;
        for (const oldSlug of row.redirectsFrom ?? []) {
          if (oldSlug && oldSlug !== row.slug) {
            map[oldSlug] = row.slug;
          }
        }
      }
      return map;
    } catch (err) {
      console.error('[middleware] committee redirect map fetch failed:', err);
      return {};
    }
  },
  ['committee-redirect-map'],
  { tags: ['committee'], revalidate: 3600 },
);

/** Headers for paths that search engines should leave out. */
function withRobots(response: NextResponse, noindex: boolean): NextResponse {
  if (noindex) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Next rewrites nextUrl's host in development, so read the header itself.
  const host = req.headers.get('host') ?? '';

  const route = routeRequest({
    host,
    pathname,
    search: req.nextUrl.search,
    portalUrl: process.env.PORTAL_URL || undefined,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || undefined,
  });
  switch (route.type) {
    case 'redirect':
      // Temporary, so a browser never remembers where a host used to lead.
      return NextResponse.redirect(
        new URL(route.url, `${req.nextUrl.protocol}//${host}`),
        307,
      );
    case 'notFound':
      return new NextResponse(null, { status: 404 });
    case 'rewrite': {
      const url = req.nextUrl.clone();
      url.pathname = route.pathname;
      return withRobots(NextResponse.rewrite(url), route.noindex);
    }
    case 'next':
      break;
  }

  if (pathname.startsWith('/committees/')) {
    const slug = pathname.replace('/committees/', '').split('/')[0];
    if (slug) {
      const redirectMap = await loadRedirectMap();
      const target = redirectMap[slug];
      if (target && target !== slug) {
        const redirectUrl = req.nextUrl.clone();
        redirectUrl.pathname = `/committees/${target}`;
        return NextResponse.redirect(redirectUrl, 301);
      }
    }
  }

  return withRobots(NextResponse.next(), route.noindex);
}

export const config = {
  matcher: [
    '/committees/:path*',
    '/studio/:path*',
    '/api/:path*',
    '/apply/:path*',
    // Every page of the applicant portal, and nothing else on the main site.
    {
      source: '/((?!_next/|_vercel/).*)',
      has: [{ type: 'host', value: 'apply\\..+' }],
    },
  ],
};
