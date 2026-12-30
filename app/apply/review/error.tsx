'use client';

/** Sanity or the database is down. Notes already typed are safe: see review-store. */
export default function ReviewError({ reset }: { reset: () => void }) {
  return (
    <main id="main-content" className="ap-shell py-16">
      <h1 className="ap-display ap-subtitle">This page did not load</h1>
      <p className="mt-2 max-w-prose">
        Something went wrong on our side. Notes you already typed are kept in
        this tab, so don’t close it.
      </p>
      <button type="button" className="ap-text-button mt-4" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
