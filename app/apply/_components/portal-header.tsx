import type { Viewer } from '@/lib/portal/types';

import { AccountMenu } from './account-menu';
import { Link } from './link';
import { HeaderSignIn } from './sign-in-button';

export type PortalSection = 'apply' | 'status' | 'review';

/** The bar and the logo. Use it alone where nobody knows who is asking. */
export function HeaderBar({ children }: { children?: React.ReactNode }) {
  return (
    <header className="ap-header">
      <div className="ap-header-inner">
        <Link href="/" className="ap-header-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/logo/png/cream/BAI_mark_cream@2x.png"
            alt="Bruin Alpha Investment, applications home"
            width={400}
            height={273}
          />
        </Link>
        {children}
      </div>
    </header>
  );
}

/** The bar across the top of every portal page. */
export function PortalHeader({
  viewer,
  active,
}: {
  viewer: Viewer | null;
  active?: PortalSection;
}) {
  if (!viewer) {
    return (
      <HeaderBar>
        <HeaderSignIn />
      </HeaderBar>
    );
  }

  const links = [
    { href: '/form', label: 'Application', isActive: active === 'apply' },
    { href: '/status', label: 'Status', isActive: active === 'status' },
    ...(viewer.officer
      ? [{ href: '/review', label: 'Review', isActive: active === 'review' }]
      : []),
  ];
  return (
    <HeaderBar>
      <div className="flex items-center gap-2 md:gap-6">
        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex items-center gap-1">
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="ap-header-link"
                  aria-current={link.isActive ? 'page' : undefined}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <AccountMenu
          userId={viewer.userId}
          isOfficer={viewer.officer !== null}
          name={viewer.name}
          email={viewer.email}
          image={viewer.image}
          links={links}
        />
      </div>
    </HeaderBar>
  );
}
