import { requireViewer } from '@/lib/portal/access';

import { PortalHeader } from '../_components/portal-header';

/** Checked above the loading state too, for the reason in form/layout.tsx. */
export default async function StatusLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const viewer = await requireViewer();
  return (
    <>
      <PortalHeader viewer={viewer} active="status" />
      <main id="main-content">{children}</main>
    </>
  );
}
