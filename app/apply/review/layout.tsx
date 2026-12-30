import type { Metadata } from 'next';

/** For every officers' page, whatever its own metadata adds. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  // The address says whose application is open, so other sites get the origin
  // only. `no-referrer` would also blank the Origin header that saving checks.
  referrer: 'strict-origin',
};

export default function ReviewLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
