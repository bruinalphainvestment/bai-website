import Link from 'next/link';

import type { OfficerViewer } from '@/lib/portal/access';

import { PortalHeader } from '../../_components/portal-header';
import '../review.css';
import '../applicant.css';
import { UnsavedNotice } from './unsaved-notice';

type ReviewPage = 'applicants' | 'release' | 'officers';

/** The frame of every officers' page. A reviewer has one page, so gets no links. */
export function ReviewShell({
  viewer,
  active,
  applicationId,
  children,
}: {
  viewer: OfficerViewer;
  /** Null on a page that is under none of the links. */
  active: ReviewPage | null;
  /** The applicant on this page, if it is about one. */
  applicationId?: string;
  children: React.ReactNode;
}) {
  const links: { page: ReviewPage; href: string; label: string }[] = [
    { page: 'applicants', href: '/review', label: 'Applicants' },
    { page: 'release', href: '/review/release', label: 'Release' },
    { page: 'officers', href: '/review/officers', label: 'Officers' },
  ];
  return (
    <>
      <PortalHeader viewer={viewer} active="review" />
      {viewer.officer === 'admin' ? (
        <nav aria-label="Review" className="rv-nav">
          <ul>
            {links.map(({ page, href, label }) => (
              <li key={page}>
                <Link
                  href={href}
                  aria-current={page === active ? 'page' : undefined}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <main id="main-content">
        <div className="rv">
          <UnsavedNotice userId={viewer.userId} applicationId={applicationId} />
          {children}
        </div>
      </main>
    </>
  );
}
