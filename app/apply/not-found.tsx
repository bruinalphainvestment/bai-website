import { getViewer } from '@/lib/portal/access';

import { Link } from './_components/link';
import { PortalHeader } from './_components/portal-header';

export default async function PortalNotFound() {
  const viewer = await getViewer().catch(() => null);
  return (
    <>
      <PortalHeader viewer={viewer} />
      <main id="main-content" className="ap-shell pt-10 md:pt-16">
        <h1 className="ap-display ap-title">Page not found</h1>
        <p className="ap-lead mt-5 max-w-[46ch]">
          The page does not exist, or you do not have access to it.
        </p>
        <Link href="/" className="ap-button mt-8">
          Go to applications
        </Link>
      </main>
    </>
  );
}
