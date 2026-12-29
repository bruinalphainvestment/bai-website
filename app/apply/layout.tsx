import type { Metadata } from 'next';
import { Inter } from 'next/font/google';

import { portalUrl } from '@/lib/portal/env';

import { PortalFooter } from './_components/portal-footer';
import './apply.css';

// The root layout loads Inter too, but globals.css reuses its variable name for
// a font size, so the family can't be read from there.
const inter = Inter({
  variable: '--font-portal-body',
  subsets: ['latin'],
  weight: ['400', '600'],
});

/** Only the landing page is for search engines; it opts back in. */
export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(portalUrl()),
    title: 'Applications | Bruin Alpha Investment at UCLA',
    alternates: { canonical: null },
    robots: { index: false, follow: false },
  };
}

/** Pages render their own `PortalHeader`, because only they know who is asking. */
export default function ApplyLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={`apply ${inter.variable}`}>
      {children}
      <PortalFooter />
    </div>
  );
}
