import { requireViewer } from '@/lib/portal/access';

import { PortalHeader } from '../_components/portal-header';

/**
 * The page checks too. Checking here as well, above the loading state, means a
 * signed-out visitor is redirected before anything is sent.
 */
export default async function FormLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const viewer = await requireViewer();
  return (
    <>
      <PortalHeader viewer={viewer} active="apply" />
      <main id="main-content" className="ap-shell">
        {children}
      </main>
    </>
  );
}
