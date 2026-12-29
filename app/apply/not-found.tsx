import { getViewer } from '@/lib/portal/access';

import { Link } from './_components/link';
import { PortalHeader } from './_components/portal-header';

export default async function PortalNotFound() {
  const viewer = await getViewer().catch(() => null);
  return (
    <>
      <PortalHeader viewer={viewer} />
      <main id="main-content" className="ap-shell pt-14 md:pt-24">
        <h1 className="ap-display ap-title">We can’t find that page</h1>
        <p className="ap-lead mt-5 max-w-[46ch]">
          The link may be wrong, or the page may have moved.
        </p>
        <Link href="/" className="ap-button mt-8">
          Go to applications
        </Link>
      </main>
    </>
  );
}
