import type { Metadata } from 'next';
import Link from 'next/link';

import { requireOfficer } from '@/lib/portal/access';
import { getMine } from '@/lib/portal/data/applications';
import { storageNotice } from '@/lib/portal/data/usage';
import { emailConfig } from '@/lib/portal/env';
import { stageLabels } from '@/lib/portal/form/defaults';
import { loadPortal } from '@/lib/portal/form/load';
import { count } from '@/lib/portal/format';

import { ApplicantList } from './_components/applicant-list';
import { EmailNotice } from './_components/email-notice';
import { ReviewShell } from './_components/review-shell';
import { StorageNotice } from './_components/storage-notice';
import { parseFilters, toParams } from './_lib/address';
import { findUndelivered } from './_lib/emails';
import { isReleased } from './_lib/list';
import { loadList } from './_lib/load';

export const metadata: Metadata = { title: 'Applicants | Review' };

/** "Resend emails" works after it answers, in a batch that ends inside a minute. */
export const maxDuration = 60;

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await requireOfficer();
  const { showAverages } = parseFilters(toParams(await searchParams));
  const { cycle } = await loadPortal();
  if (!cycle) {
    return (
      <ReviewShell viewer={viewer} active="applicants">
        <h1 className="ap-display rv-title">Applicants</h1>
        <p className="mt-4 max-w-prose">
          There is no current application cycle. Select one in the Studio under
          Applications → Portal Page.
        </p>
      </ReviewShell>
    );
  }

  const [items, mine, storage] = await Promise.all([
    loadList(viewer, cycle.id, { showAverages, sections: cycle.sections }),
    getMine(viewer, cycle.id),
    storageNotice(viewer),
  ]);
  const isAdmin = viewer.officer === 'admin';
  const hasApplied = Boolean(mine?.submittedAt);
  const unreleased = items.filter((item) => !isReleased(item)).length;
  const notices = (
    <>
      {storage ? <StorageNotice notice={storage} /> : null}
      {isAdmin ? (
        <EmailNotice
          undelivered={findUndelivered(items)}
          isEmailSetUp={emailConfig() !== null}
          userId={viewer.userId}
        />
      ) : null}
    </>
  );

  return (
    <ReviewShell viewer={viewer} active="applicants">
      {items.length === 0 ? (
        <>
          <h1 className="ap-display rv-title mb-5">{cycle.title} applicants</h1>
          {notices}
          <p className="border-t border-(--ap-hairline) py-10">
            {hasApplied
              ? 'No other applications have been submitted. Your own application is hidden.'
              : 'No applications have been submitted.'}
          </p>
        </>
      ) : (
        <ApplicantList
          title={cycle.title}
          items={items}
          stageLabels={stageLabels(cycle)}
          userId={viewer.userId}
          isAdmin={isAdmin}
          isOwnHidden={hasApplied}
          notices={notices}
          actions={
            <>
              <a
                href={`/api/portal/export?cycle=${encodeURIComponent(cycle.id)}`}
                download
                className="rv-button"
              >
                Download CSV
              </a>
              {isAdmin && unreleased > 0 ? (
                // On a phone, the link in the navigation right above is enough.
                <Link
                  href="/review/release"
                  className="rv-button max-md:hidden"
                >
                  Release {count(unreleased, 'decision')}
                </Link>
              ) : null}
            </>
          }
        />
      )}
    </ReviewShell>
  );
}
