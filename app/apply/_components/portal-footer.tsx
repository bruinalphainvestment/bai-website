import { stegaClean } from 'next-sanity';

import { loadContactEmail } from '@/lib/portal/form/current';
import { DEFAULT_SITE_URL } from '@/lib/portal/routing';
import { sanityFetch } from '@/sanity/lib/live';
import { siteSettingsQuery } from '@/sanity/lib/queries';

import { Link } from './link';

/** What the main site's footer says about UCLA, for when Sanity can't be read. */
const INDEPENDENCE =
  'This organization acts independently of UCLA and does not represent the University.';

/** The footer must never take a page down, so a failed read uses the defaults. */
async function loadFooter(): Promise<{ email: string; disclaimer: string }> {
  const [email, settings] = await Promise.all([
    loadContactEmail(),
    process.env.NEXT_PUBLIC_USE_SANITY === 'true'
      ? sanityFetch({ query: siteSettingsQuery, stega: false }).catch(() => null)
      : null,
  ]);
  return {
    email,
    disclaimer: stegaClean(settings?.data?.disclaimer) || INDEPENDENCE,
  };
}

export async function PortalFooter() {
  const { email, disclaimer } = await loadFooter();
  return (
    <footer className="ap-shell">
      <div className="ap-footer">
        <ul className="ap-footer-links">
          <li>
            <Link href="/privacy" className="ap-quiet-link">
              Privacy policy
            </Link>
          </li>
          <li>
            <a href={`mailto:${email}`} className="ap-quiet-link">
              {email}
            </a>
          </li>
          <li>
            <a href={DEFAULT_SITE_URL} className="ap-quiet-link">
              Club website
            </a>
          </li>
        </ul>
        <p className="ap-muted mt-2 max-w-[72ch]">{disclaimer}</p>
      </div>
    </footer>
  );
}
