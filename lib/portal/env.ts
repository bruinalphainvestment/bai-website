import 'server-only';

import { DEFAULT_PORTAL_URL } from './routing';

/**
 * Every read is lazy, so a missing variable breaks the portal feature that
 * needs it and never `next build` or the main site.
 */

function read(name: string): string | null {
  return process.env[name]?.trim() || null;
}

export class MissingEnvError extends Error {
  constructor(name: string) {
    super(`${name} is not set`);
    this.name = 'MissingEnvError';
  }
}

function need(name: string): string {
  const value = read(name);
  if (!value) throw new MissingEnvError(name);
  return value;
}

/** True on any Vercel deployment, previews included. */
export function isHosted(): boolean {
  return Boolean(process.env.VERCEL);
}

export function databaseUrl(): string {
  return need('DATABASE_URL');
}

/** PGlite is for this machine only: a deployment always uses Postgres. */
export function usesPglite(): boolean {
  return read('PORTAL_DB') === 'pglite' && !isHosted();
}

export function blobToken(): string | null {
  return read('BLOB_READ_WRITE_TOKEN');
}

/** Origin of the portal, without a trailing slash. */
export function portalUrl(): string {
  const configured = read('PORTAL_URL');
  if (configured) return new URL(configured).origin;
  return isHosted() ? DEFAULT_PORTAL_URL : 'http://apply.localhost:3000';
}

/**
 * Email and password sign-in for Playwright and local work. Needs an explicit
 * flag AND a machine that is not Vercel, so no deployment can turn it on.
 */
export function testAuthEnabled(): boolean {
  return process.env.PORTAL_TEST_AUTH === '1' && !isHosted();
}

export function authSecret(): string {
  if (!isHosted() && process.env.NODE_ENV !== 'production') {
    return read('BETTER_AUTH_SECRET') ?? 'local-development-only-not-a-secret';
  }
  return need('BETTER_AUTH_SECRET');
}

export function googleCredentials(): {
  clientId: string;
  clientSecret: string;
} | null {
  const clientId = read('GOOGLE_CLIENT_ID');
  const clientSecret = read('GOOGLE_CLIENT_SECRET');
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Admins who need no database row, so a new deployment has someone to add the rest. */
export function bootstrapAdmins(): string[] {
  const emails = (read('PORTAL_ADMIN_EMAILS') ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(emails)];
}

export function emailConfig(): {
  accountId: string;
  token: string;
  from: string;
} | null {
  const accountId = read('CLOUDFLARE_ACCOUNT_ID');
  const token = read('CLOUDFLARE_EMAIL_TOKEN');
  const from = read('PORTAL_EMAIL_FROM');
  return accountId && token && from ? { accountId, token, from } : null;
}
