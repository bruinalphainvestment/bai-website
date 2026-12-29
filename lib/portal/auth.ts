import 'server-only';

import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import { getDb, type Db } from './db';
import { authSchema } from './db/schema';
import {
  authSecret,
  googleCredentials,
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
    account: { updateAccountOnSignIn: false },
    databaseHooks: {
      user: {
        create: {
          // Test accounts have no inbox to verify with.
          before: async () =>
            testAuth ? { data: { emailVerified: true } } : undefined,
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
    onAPIError: { errorURL: `${portalUrl()}/?signin=failed` },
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
