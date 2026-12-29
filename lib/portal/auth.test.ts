import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { viewerFromHeaders } from './access';
import { createAuth, getAuth } from './auth';
import type { Db } from './db';
import { account, portalOfficer, user } from './db/schema';
import { useTestDb } from './db/testing';

const ORIGIN = 'https://apply.example.com';

let db: Db;
beforeAll(async () => {
  db = await useTestDb();
});
beforeEach(() => {
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('PORTAL_URL', ORIGIN);
  vi.stubEnv('BETTER_AUTH_SECRET', 'x'.repeat(32));
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function post(path: string, body: object, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}/api/auth${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
}

function cookies(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

const person = (email: string) => ({
  name: 'Test',
  email,
  password: 'correct horse battery',
});

describe('the test sign-in', () => {
  it.each([
    ['without the flag', { PORTAL_TEST_AUTH: undefined }],
    ['with another value', { PORTAL_TEST_AUTH: 'true' }],
    ['on Vercel', { PORTAL_TEST_AUTH: '1', VERCEL: '1' }],
  ])('does not exist %s', async (_, env) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const auth = createAuth(db);
    for (const path of ['/sign-up/email', '/sign-in/email']) {
      const response = await auth.handler(post(path, person('off@example.com')));
      expect(response.status).toBe(404);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
  });

  it('works locally, with a host-only cookie and a role read every time', async () => {
    vi.stubEnv('PORTAL_TEST_AUTH', '1');
    const auth = await getAuth();
    const email = 'Officer@example.com';
    const response = await auth.handler(post('/sign-up/email', person(email)));
    expect(response.status).toBe(200);
    for (const cookie of response.headers.getSetCookie()) {
      expect(cookie).not.toMatch(/domain=/i);
      expect(cookie).toMatch(/secure/i);
      expect(cookie).toMatch(/httponly/i);
    }

    const headers = new Headers({ cookie: cookies(response) });
    expect(await viewerFromHeaders(headers)).toMatchObject({
      email: email.toLowerCase(),
      officer: null,
    });
    await db.insert(portalOfficer).values({
      email: email.toLowerCase(),
      role: 'reviewer',
      addedBy: 'setup',
    });
    expect((await viewerFromHeaders(headers))?.officer).toBe('reviewer');
    await db.delete(portalOfficer);
    expect((await viewerFromHeaders(headers))?.officer).toBeNull();
    vi.stubEnv('PORTAL_ADMIN_EMAILS', email);
    expect((await viewerFromHeaders(headers))?.officer).toBe('admin');

    // An address nobody verified is nobody.
    await db.update(user).set({ emailVerified: false });
    expect(await viewerFromHeaders(headers)).toBeNull();
  });

  it('reads no session from a missing or made-up cookie', async () => {
    expect(await viewerFromHeaders(new Headers())).toBeNull();
    const cookie = '__Secure-better-auth.session_token=made.up';
    expect(await viewerFromHeaders(new Headers({ cookie }))).toBeNull();
  });
});

describe('Google', () => {
  /** Goes to Google and back, with the token endpoint answering for `claims`. */
  async function signIn(claims: Record<string, unknown>) {
    const auth = createAuth(db);
    const started = await auth.handler(
      post('/sign-in/social', { provider: 'google', callbackURL: '/form' }),
    );
    const { url } = (await started.json()) as { url: string };
    const google = new URL(url);

    const encode = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString('base64url');
    vi.stubGlobal('fetch', async () =>
      Response.json({
        access_token: 'google-access',
        refresh_token: 'google-refresh',
        id_token: `${encode({ alg: 'none' })}.${encode(claims)}.x`,
        expires_in: 3600,
        token_type: 'Bearer',
      }),
    );
    const callback = new URL(`${ORIGIN}/api/auth/callback/google`);
    callback.searchParams.set('code', 'code');
    callback.searchParams.set('state', google.searchParams.get('state') ?? '');
    const finished = await auth.handler(
      new Request(callback, { headers: { cookie: cookies(started) } }),
    );
    return { google, finished };
  }

  it('shows the account chooser and stores no Google tokens', async () => {
    const claims = {
      sub: 'google-1',
      email: 'Applicant@example.com',
      email_verified: true,
      name: 'Applicant',
    };
    const { google, finished } = await signIn(claims);
    expect(google.searchParams.get('prompt')).toBe('select_account');
    expect(google.searchParams.get('redirect_uri')).toBe(
      `${ORIGIN}/api/auth/callback/google`,
    );
    expect(finished.headers.get('location')).toBe('/form');
    expect(cookies(finished)).toContain('session_token');

    await signIn({ ...claims, name: 'Renamed' });
    const accounts = await db.select().from(account);
    const linked = accounts.filter(({ providerId }) => providerId === 'google');
    expect(linked).toHaveLength(1);
    expect(linked[0]).toMatchObject({
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
  });

  it.each([false, undefined])('refuses email_verified: %s', async (verified) => {
    const { finished } = await signIn({
      sub: `google-${verified}`,
      email: 'unverified@example.com',
      email_verified: verified,
      name: 'Nobody',
    });
    expect(finished.headers.get('location')).toContain('email_not_verified');
    expect(cookies(finished)).not.toContain('session_token=');
    const emails = (await db.select().from(user)).map(({ email }) => email);
    expect(emails).not.toContain('unverified@example.com');
  });

  it('refuses to send people to another site afterwards', async () => {
    const response = await createAuth(db).handler(
      post('/sign-in/social', {
        provider: 'google',
        callbackURL: 'https://www.example.com/',
      }),
    );
    expect(response.status).toBe(403);
  });
});
