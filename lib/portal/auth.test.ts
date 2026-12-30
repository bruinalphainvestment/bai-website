import { inspect } from 'node:util';

import { eq, sql } from 'drizzle-orm';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { viewerFromHeaders } from './access';
import { createAuth, getAuth, handleAuthRequest } from './auth';
import type { Db } from './db';
import { account, portalOfficer, user, verification } from './db/schema';
import { useTestDb } from './db/testing';
import { isLocal, usesPglite } from './env';
import { getStore } from './files/store';

const ORIGIN = 'https://apply.localhost';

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

function post(
  path: string,
  body: object,
  headers: Record<string, string> = {},
) {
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

describe('shortcuts for local work', () => {
  it.each<[boolean, Record<string, string | undefined>]>([
    [true, { PORTAL_URL: undefined }],
    [true, { PORTAL_URL: 'http://localhost:3000' }],
    [true, { PORTAL_URL: 'http://apply.localhost:3107' }],
    [false, { PORTAL_URL: 'http://apply.localhost:3000', VERCEL: '1' }],
    [false, { PORTAL_URL: 'https://apply.example.com' }],
    [false, { PORTAL_URL: 'https://localhost.example.com' }],
    [false, { PORTAL_URL: 'https://notlocalhost' }],
  ])('are %s for %j', (expected, env) => {
    vi.stubEnv('PORTAL_DB', 'pglite');
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', undefined);
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    expect(isLocal()).toBe(expected);
    expect(usesPglite()).toBe(expected);
    if (expected) expect(getStore()).toBeDefined();
    else expect(getStore).toThrow('BLOB_READ_WRITE_TOKEN');
  });
});

describe('the test sign-in', () => {
  it.each([
    [
      'at a public address',
      { PORTAL_TEST_AUTH: '1', PORTAL_URL: 'https://apply.example.com' },
    ],
    ['without the flag', { PORTAL_TEST_AUTH: undefined }],
    ['with another value', { PORTAL_TEST_AUTH: 'true' }],
    ['on Vercel', { PORTAL_TEST_AUTH: '1', VERCEL: '1' }],
  ])('does not exist %s', async (_, env) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const auth = createAuth(db);
    for (const path of ['/sign-up/email', '/sign-in/email']) {
      const response = await auth.handler(
        post(path, person('off@example.com')),
      );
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

/** Up to Google's page. The cookie is what this browser brings back from there. */
async function startSignIn() {
  const started = await handleAuthRequest(
    post('/sign-in/social', { provider: 'google', callbackURL: '/form' }),
  );
  const { url } = (await started.json()) as { url: string };
  const google = new URL(url);
  const state = google.searchParams.get('state') ?? '';
  return { google, state, cookie: cookies(started) };
}

/** Back from Google, with the token endpoint answering for `claims`. */
function comeBack(
  claims: Record<string, unknown>,
  { state, cookie }: { state: string; cookie: string },
) {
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
  callback.searchParams.set('state', state);
  return handleAuthRequest(new Request(callback, { headers: { cookie } }));
}

describe('Google', () => {
  beforeEach(async () => {
    // Auth is built once per database, and earlier tests had other settings.
    db = await useTestDb();
  });

  async function signIn(claims: Record<string, unknown>) {
    const started = await startSignIn();
    const finished = await comeBack(claims, started);
    return { google: started.google, finished };
  }

  it('keeps a sign-in under way in the browser, so giving up leaves nothing', async () => {
    const { state, cookie } = await startSignIn();
    expect(await db.select().from(verification)).toEqual([]);
    // Encrypted: the browser can't read or change what it holds.
    expect(state).toBeTruthy();
    expect(cookie).not.toContain(state);
  });

  it('refuses a callback that this browser did not ask for', async () => {
    const claims = {
      sub: 'google-forged',
      email: 'forged@example.com',
      email_verified: true,
      name: 'Forged',
    };
    const mine = await startSignIn();
    const theirs = await startSignIn();
    const forged = [
      { state: theirs.state, cookie: '' },
      { state: theirs.state, cookie: mine.cookie },
      { state: '', cookie: mine.cookie },
      { state: mine.state, cookie: `${mine.cookie.slice(0, -4)}0000` },
    ];
    for (const attempt of forged) {
      const response = await comeBack(claims, attempt);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.origin).toBe(ORIGIN);
      expect(location.searchParams.get('signin')).toBe('failed');
      expect(cookies(response)).not.toContain('session_token=');
    }
    expect(await db.select().from(user)).toEqual([]);
    const { finished } = await signIn(claims);
    expect(finished.headers.get('location')).toBe('/form');
  });

  it('gives a sign-in ten minutes', async () => {
    const started = await startSignIn();
    vi.useFakeTimers({ now: Date.now() + 11 * 60 * 1000, toFake: ['Date'] });
    const response = await comeBack({ sub: 'late' }, started).finally(() =>
      vi.useRealTimers(),
    );
    expect(response.headers.get('location')).toContain('signin=failed');
  });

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

  it.each([false, undefined])(
    'refuses email_verified: %s',
    async (verified) => {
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
    },
  );

  it('lets the same account back in, and picks up a new name', async () => {
    const claims = {
      sub: 'google-repeat',
      email: 'repeat@example.com',
      email_verified: true,
      name: 'Before',
    };
    await signIn(claims);
    const { finished } = await signIn({ ...claims, name: 'After' });
    expect(finished.headers.get('location')).toBe('/form');
    const headers = new Headers({ cookie: cookies(finished) });
    expect(await viewerFromHeaders(headers)).toMatchObject({
      email: 'repeat@example.com',
      name: 'After',
    });
  });

  it('keeps a reissued address out of the earlier account', async () => {
    const claims = {
      email: 'reissued@example.com',
      email_verified: true,
      name: 'Person',
    };
    await signIn({ ...claims, sub: 'google-old-owner' });
    const { finished } = await signIn({ ...claims, sub: 'google-new-owner' });
    const location = new URL(finished.headers.get('location') ?? '');
    expect(location.origin).toBe(ORIGIN);
    expect(location.pathname).toBe('/');
    expect(location.searchParams.get('signin')).toBe('failed');
    expect(location.searchParams.get('error')).toBe('account_not_linked');
    expect(cookies(finished)).not.toContain('session_token=');
    const linked = await db
      .select()
      .from(account)
      .where(eq(account.accountId, 'google-new-owner'));
    expect(linked).toEqual([]);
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

describe('when the database fails', () => {
  it('prints nothing about the person, and says so after Google', async () => {
    vi.stubEnv('PORTAL_TEST_AUTH', '1');
    // The last test's auth was built without the flag.
    db = await useTestDb();
    const started = await startSignIn();
    await db.execute(sql`alter table portal_user rename to hidden`);
    const printed: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => {
        printed.push(args);
      });
    }

    const signUp = post('/sign-up/email', person('secret@example.com'));
    const response = await handleAuthRequest(signUp);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret');

    const callback = await comeBack(
      {
        sub: 'google-secret',
        email: 'secret@example.com',
        email_verified: true,
        name: 'secret',
      },
      started,
    );
    expect(callback.headers.get('location')).toMatch(
      `${ORIGIN}/?signin=failed&error=`,
    );
    vi.restoreAllMocks();
    expect(printed.length).toBeGreaterThan(0);
    expect(inspect(printed, { depth: null })).not.toContain('secret');
  });
});
