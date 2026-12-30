import 'server-only';

import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import { getDb, type Db } from './db';
import { DatabaseError } from './db/safe';
import { authSchema } from './db/schema';
import {
  authSecret,
  googleCredentials,
  MissingEnvError,
  portalUrl,
  testAuthEnabled,
} from './env';

/** Endpoints better-auth ships that the portal has no use for. */
const UNUSED_PATHS = [
  '/update-user',
  '/link-social',
  '/unlink-account',
  '/get-access-token',
  '/refresh-token',
  '/account-info',
];

export function createAuth(db: Db) {
  const google = googleCredentials();
  const testAuth = testAuthEnabled();

  return betterAuth({
    appName: 'Bruin Alpha Investment applications',
    baseURL: portalUrl(),
    // The only origin trusted, for requests and for redirects after sign-in.
    trustedOrigins: [portalUrl()],
    secret: authSecret(),
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: authSchema,
      transaction: true,
    }),
    socialProviders: google
      ? {
          google: {
            ...google,
            prompt: 'select_account',
            disableIdTokenSignIn: true,
            // Officer access goes by email, so an address that changed at
            // Google must change here too.
            overrideUserInfoOnSignIn: true,
          },
        }
      : {},
    emailAndPassword: { enabled: testAuth },
    disabledPaths: testAuth
      ? UNUSED_PATHS
      : [...UNUSED_PATHS, '/sign-in/email', '/sign-up/email'],
    user: {
      validateUserInfo: ({ user, source }) =>
        source.method === 'oauth' && user.emailVerified !== true
          ? {
              error: 'email_not_verified',
              errorDescription: 'Verify this email address with Google first.',
            }
          : undefined,
    },
    account: {
      // In the database, every sign-in that someone gives up on would leave a row
      // that nothing removes. The cookie is encrypted, and the callback is refused
      // unless Google sends back the code inside it.
      storeStateStrategy: 'cookie',
      updateAccountOnSignIn: false,
      // A Google account is its own person. Linking by email would hand an
      // address that was given to someone new the application of whoever had it.
      accountLinking: { enabled: false },
    },
    databaseHooks: {
      user: {
        create: {
          // Test accounts have no inbox to verify with.
          before: async () =>
            testAuth ? { data: { emailVerified: true } } : undefined,
        },
      },
      session: {
        create: {
          // Nothing reads them, so where someone signs in from isn't kept.
          before: async () => ({ data: { ipAddress: null, userAgent: null } }),
        },
      },
      account: {
        create: {
          // The portal never calls Google again, so it keeps no tokens.
          before: async () => ({
            data: {
              accessToken: null,
              refreshToken: null,
              idToken: null,
              accessTokenExpiresAt: null,
              refreshTokenExpiresAt: null,
            },
          }),
        },
      },
    },
    // Said out loud because better-auth drops both checks when it finds a
    // variable named TEST in the environment.
    advanced: { disableOriginCheck: false, disableCSRFCheck: false },
    rateLimit: {
      // A Playwright run signs up many people from one address.
      enabled: testAuth ? false : undefined,
      customRules: {
        // The default is 3 per 10 seconds for one address, and everyone on
        // campus wifi shares one: an info session would lock itself out.
        '/sign-in/social': { window: 10, max: 100 },
        '/callback/*': { window: 10, max: 100 },
        '/get-session': { window: 10, max: 1000 },
      },
    },
    onAPIError: {
      errorURL: `${portalUrl()}/?signin=failed`,
      // Otherwise better-auth prints the whole error; see handleAuthRequest.
      throw: true,
    },
    telemetry: { enabled: false },
    logger: {
      // Messages only: the extra arguments can hold an email or a token.
      log: (level, message) => {
        if (level === 'error') console.error('[portal auth]', message);
      },
    },
  } satisfies BetterAuthOptions);
}

export type Auth = ReturnType<typeof createAuth>;

let built: { db: Db; auth: Auth } | undefined;

/** Built on first use, so a build without secrets still succeeds. */
export async function getAuth(): Promise<Auth> {
  const db = await getDb();
  if (built?.db !== db) built = { db, auth: createAuth(db) };
  return built.auth;
}

/**
 * Answers a request to /api/auth. When something breaks it logs the kind of
 * error and nothing more, and someone coming back from Google lands on the
 * landing page with `error=server_error` instead of a blank page.
 */
export async function handleAuthRequest(request: Request): Promise<Response> {
  try {
    const auth = await getAuth();
    return await auth.handler(request);
  } catch (error) {
    const isSafe =
      error instanceof DatabaseError || error instanceof MissingEnvError;
    const kind = error instanceof Error ? error.name : 'unknown';
    console.error('[portal auth]', isSafe ? error.message : kind);
    if (new URL(request.url).pathname.startsWith('/api/auth/callback/')) {
      const location = `${portalUrl()}/?signin=failed&error=server_error`;
      return new Response(null, { status: 302, headers: { location } });
    }
    return Response.json({ code: 'SERVER_ERROR' }, { status: 500 });
  }
}
