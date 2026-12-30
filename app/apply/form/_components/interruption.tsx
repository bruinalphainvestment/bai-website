'use client';

import { useState } from 'react';

import { signInWithGoogle } from '@/lib/portal/auth-client';

import { pacificMoment } from '../../_components/format';
import { Link } from '../../_components/link';
import type { DraftState, DraftStore } from '../_lib/draft-store';

/**
 * Stays at the bottom of the screen when saving has stopped or the page is out
 * of date, so someone in the middle of an answer sees it. What they typed stays
 * where it is.
 */
export function Interruption({
  state,
  store,
  contactEmail,
}: {
  state: DraftState;
  store: DraftStore;
  contactEmail: string;
}) {
  const content = contentFor(state, store, contactEmail);
  return (
    <div role="alert" className="sticky bottom-0 z-20">
      {content ? (
        <div className="ap-on-navy mt-10 px-5 py-5 shadow-[0_-18px_40px_-20px_rgb(10_20_40/0.6)] sm:px-7">
          {content}
        </div>
      ) : null}
    </div>
  );
}

function contentFor(
  state: DraftState,
  store: DraftStore,
  contactEmail: string,
): React.ReactNode {
  switch (state.block) {
    case 'signedOut':
      return (
        <SignInAgain store={store}>
          You’ve been signed out. Your answers are still here. Sign in again
          and we’ll save them.
        </SignInAgain>
      );
    case 'account':
      return (
        <SignInAgain store={store}>
          This browser is now signed in to a different account, so we stopped
          saving here. Sign in with the account you started with to carry on.
        </SignInAgain>
      );
    case 'closed':
      return (
        <>
          <p className="font-semibold">Applications have closed.</p>
          <p className="mt-1">
            {state.submission
              ? `The officers have the version you submitted ${pacificMoment(state.submission.submittedAt)}. Changes after that weren’t submitted.`
              : 'This application wasn’t submitted in time. Your answers are still on this page if you want to copy them.'}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-6">
            <Link href="/status" className="ap-text-button">
              See your status
            </Link>
            <a href={`mailto:${contactEmail}`} className="ap-text-button">
              Email us
            </a>
          </p>
        </>
      );
    case 'missing':
      return (
        <>
          <p>
            We can’t find this application any more, so we can’t save to it.
            Copy anything you want to keep, then email us at{' '}
            <a href={`mailto:${contactEmail}`} className="ap-link">
              {contactEmail}
            </a>
            .
          </p>
        </>
      );
    case null:
      return state.formChanged ? <FormChanged store={store} /> : null;
  }
}

function SignInAgain({
  store,
  children,
}: {
  store: DraftStore;
  children: React.ReactNode;
}) {
  const [phase, setPhase] = useState<'idle' | 'leaving' | 'failed'>('idle');

  async function handleSignIn() {
    setPhase('leaving');
    store.leave();
    const { search } = window.location;
    const started = await signInWithGoogle(`/form${search}`).catch(() => false);
    if (started) return;
    store.stay();
    setPhase('failed');
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
      <p className="max-w-[52ch] flex-1 basis-64">
        {children}
        {phase === 'failed' ? (
          <span className="ap-error-text mt-1 block font-semibold">
            We couldn’t reach Google. Try again.
          </span>
        ) : null}
      </p>
      <button
        type="button"
        className="ap-button"
        disabled={phase === 'leaving'}
        onClick={handleSignIn}
      >
        {phase === 'leaving' ? 'Opening Google' : 'Sign in again'}
      </button>
    </div>
  );
}

function FormChanged({ store }: { store: DraftStore }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
      <p className="max-w-[52ch] flex-1 basis-64">
        The club changed this form after you opened it, so we’ve stopped saving
        here. Reload to see the current questions. Your answers will still be
        here.
      </p>
      <button
        type="button"
        className="ap-button"
        onClick={() => {
          store.leave();
          window.location.reload();
        }}
      >
        Reload
      </button>
    </div>
  );
}
