'use client';

import { DEFAULT_LANDING } from '@/lib/portal/form/defaults';

import { HeaderBar } from './_components/portal-header';

export default function PortalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const { contactEmail } = DEFAULT_LANDING;
  return (
    <>
      <HeaderBar />
      <main id="main-content" className="ap-shell pt-14 md:pt-24">
        <h1 className="ap-display ap-title">This page didn’t load</h1>
        <p className="ap-lead mt-5 max-w-[46ch]">
          Something went wrong on our side. Answers that were saved are still
          saved.
        </p>
        <button
          type="button"
          className="ap-button mt-8"
          onClick={() => unstable_retry()}
        >
          Try again
        </button>
        <p className="ap-muted mt-8 max-w-[52ch]">
          If it keeps happening, email{' '}
          <a href={`mailto:${contactEmail}`} className="ap-link break-words">
            {contactEmail}
          </a>
          {error.digest ? ` and include this code: ${error.digest}` : null}.
        </p>
      </main>
    </>
  );
}
