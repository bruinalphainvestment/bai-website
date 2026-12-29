import { stegaClean } from 'next-sanity';

import { DEFAULT_LANDING } from '@/lib/portal/form/defaults';
import { loadPortal } from '@/lib/portal/form/load';
import { DEFAULT_SITE_URL } from '@/lib/portal/routing';
import { sanityFetch } from '@/sanity/lib/live';
import { siteSettingsQuery } from '@/sanity/lib/queries';

import { Link } from './link';

/** What the main site's footer says about UCLA, for when Sanity can't be read. */
const INDEPENDENCE =
  'This organization acts independently of UCLA and does not represent the University.';

/** The footer must never take a page down, so a failed read uses the defaults. */
async function loadFooter(): Promise<{ email: string; disclaimer: string }> {
  const [portal, settings] = await Promise.allSettled([
    loadPortal(),
    process.env.NEXT_PUBLIC_USE_SANITY === 'true'
      ? sanityFetch({ query: siteSettingsQuery, stega: false })
      : null,
  ]);
  const disclaimer =
    settings.status === 'fulfilled'
      ? stegaClean(settings.value?.data?.disclaimer)
      : null;
  return {
    email:
      portal.status === 'fulfilled'
        ? portal.value.landing.contactEmail
        : DEFAULT_LANDING.contactEmail,
    disclaimer: disclaimer || INDEPENDENCE,
  };
}

export async function PortalFooter() {
  const { email, disclaimer } = await loadFooter();
  return (
    <footer className="ap-shell">
      <div className="ap-footer">
        <ul className="ap-footer-links">
          <li>
            <Link href="/privacy" className="ap-link">
              Privacy
            </Link>
          </li>
          <li>
            <a href={`mailto:${email}`} className="ap-link">
              {email}
            </a>
          </li>
          <li>
            <a href={DEFAULT_SITE_URL} className="ap-link">
              About the club
            </a>
          </li>
        </ul>
        <p className="ap-muted mt-5 max-w-[72ch]">{disclaimer}</p>
      </div>
    </footer>
  );
}
