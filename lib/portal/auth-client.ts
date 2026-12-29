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

/** Signs out, then loads the landing page fresh so no private data stays on screen. */
export async function signOut(): Promise<void> {
  await client.signOut();
  window.location.assign('/');
}
