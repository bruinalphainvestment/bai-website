import { describe, expect, it } from 'vitest';

import { routeRequest, type RouteDecision } from './routing';

const APPLY = 'apply.bruinalphainvestment.com';
const WWW = 'www.bruinalphainvestment.com';

const rewrite = (pathname: string, noindex = true): RouteDecision => ({
  type: 'rewrite',
  pathname,
  noindex,
});
const redirect = (url: string): RouteDecision => ({ type: 'redirect', url });
const next = (noindex: boolean): RouteDecision => ({ type: 'next', noindex });
const notFound: RouteDecision = { type: 'notFound' };

describe('routeRequest', () => {
  const table: [host: string, path: string, expected: RouteDecision][] = [
    // The portal host.
    [APPLY, '/', rewrite('/apply', false)],
    [APPLY, '/form', rewrite('/apply/form')],
    [APPLY, '/review/abc', rewrite('/apply/review/abc')],
    [APPLY, '/application', rewrite('/apply/application')],
    [APPLY, '/committees/tech', rewrite('/apply/committees/tech')],
    [APPLY, '/apply', redirect('/')],
    [APPLY, '/apply/form', redirect('/form')],
    [APPLY, '/apply//evil.com', redirect('/evil.com')],
    [APPLY, '/apply/\\evil.com', redirect('/evil.com')],
    [APPLY, '/studio', redirect(`https://${WWW}/studio`)],
    [APPLY, '/studio/desk', redirect(`https://${WWW}/studio/desk`)],
    [APPLY, '/api/auth/get-session', next(true)],
    [APPLY, '/api/portal/files', next(true)],
    [APPLY, '/_next/static/x.js', next(true)],
    [APPLY, '/_vercel/insights/view', next(true)],
    [APPLY, '/brand/logo/a.png', next(true)],
    [APPLY, '/favicon.ico', next(true)],
    [APPLY.toUpperCase(), '/form', rewrite('/apply/form')],
    // The main site keeps what it had.
    [WWW, '/', next(false)],
    [WWW, '/join', next(false)],
    [WWW, '/application', next(false)],
    [WWW, '/committees/tech', next(false)],
    [WWW, '/studio', next(true)],
    [WWW, '/api/revalidate', next(true)],
    [WWW, '/apply', redirect(`https://${APPLY}/`)],
    [WWW, '/apply/form', redirect(`https://${APPLY}/form`)],
    [WWW, '/api/auth/sign-in/social', notFound],
    [WWW, '/api/portal/export', notFound],
    ['preview.vercel.app', '/api/auth', notFound],
    ['', '/api/auth', notFound],
    // A host that only contains the word is not the portal.
    ['apply-evil.example.com', '/form', next(false)],
    ['www.apply.example.com', '/api/portal/files', notFound],
    // This machine.
    [
      'localhost:3000',
      '/apply/form',
      redirect('http://apply.localhost:3000/form'),
    ],
    ['127.0.0.1:3100', '/apply', redirect('http://apply.localhost:3100/')],
    ['localhost:3000', '/api/portal/files', notFound],
    ['apply.localhost:3000', '/form', rewrite('/apply/form')],
    ['apply.localhost:3000', '/studio', next(true)],
  ];

  it.each(table)('%s%s', (host, pathname, expected) => {
    expect(routeRequest({ host, pathname, search: '' })).toEqual(expected);
  });

  it('keeps the query string on redirects', () => {
    expect(
      routeRequest({ host: WWW, pathname: '/apply/form', search: '?a=1' }),
    ).toEqual(redirect(`https://${APPLY}/form?a=1`));
    expect(
      routeRequest({ host: APPLY, pathname: '/apply/form', search: '?a=1' }),
    ).toEqual(redirect('/form?a=1'));
  });

  it('uses the configured origins', () => {
    expect(
      routeRequest({
        host: 'staging.example.com',
        pathname: '/apply',
        search: '',
        portalUrl: 'https://apply.example.com/',
      }),
    ).toEqual(redirect('https://apply.example.com/'));
  });
});
