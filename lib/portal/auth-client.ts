'use client';

import { createAuthClient } from 'better-auth/react';

const client = createAuthClient();

/**
 * Leaves for Google's account chooser and comes back to `next`, a path inside
 * the portal. Resolves only when it could not start: false means show an error.
 * A sign-in that fails at Google comes back to `/?signin=failed&error=<code>`.
 */
export async function signInWithGoogle(next = '/form'): Promise<boolean> {
  const { error } = await client.signIn.social({
    provider: 'google',
    callbackURL: next,
    errorCallbackURL: '/?signin=failed',
  });
  return !error;
}

/** Ends the session. False when it could not, so the person is still signed in. */
export async function endSession(): Promise<boolean> {
  try {
    // Without a limit, a stalled connection leaves the page on "Signing out".
    const { error } = await client.signOut({
      fetchOptions: { timeout: 15_000 },
    });
    return !error;
  } catch {
    return false;
  }
}
