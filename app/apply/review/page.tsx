import type { Metadata } from 'next';
import Link from 'next/link';

import { requireOfficer } from '@/lib/portal/access';
import { getMine } from '@/lib/portal/data/applications';
import { storageNotice } from '@/lib/portal/data/usage';
import { emailConfig } from '@/lib/portal/env';
import { loadPortal } from '@/lib/portal/form/load';
import { count } from '@/lib/portal/format';

import { ApplicantList } from './_components/applicant-list';
import { EmailNotice } from './_components/email-notice';
import { ReviewShell } from './_components/review-shell';
import { StorageNotice } from './_components/storage-notice';
import { findUndelivered } from './_lib/emails';
import { isReleased, parseFilters, toParams } from './_lib/list';
import { loadList } from './_lib/load';
import { stageLabels } from './_lib/stages';

export const metadata: Metadata = { title: 'Applicants | Review' };

/** "Send again" works after it answers, in a batch that ends inside a minute. */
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
          No application cycle is current. Choose one in the Studio, under
          Applications → Portal Page, and its applicants show here.
        </p>
      </ReviewShell>
    );
  }

  const [items, mine, storage] = await Promise.all([
    loadList(viewer, cycle.id, { showAverages }),
    getMine(viewer, cycle.id),
    storageNotice(viewer),
  ]);
  const isAdmin = viewer.officer === 'admin';
  const unreleased = items.filter((item) => !isReleased(item)).length;

  return (
    <ReviewShell viewer={viewer} active="applicants">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="ap-display rv-title">{cycle.title} applicants</h1>
        {items.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/portal/export?cycle=${encodeURIComponent(cycle.id)}`}
              download
              className="rv-button"
            >
              Download CSV
            </a>
            {isAdmin && unreleased > 0 ? (
              <Link
                href="/review/release"
                className="rv-button rv-button-primary"
              >
                Release {count(unreleased, 'decision')}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {storage ? <StorageNotice notice={storage} /> : null}
      {isAdmin ? (
        <EmailNotice
          undelivered={findUndelivered(items)}
          isEmailSetUp={emailConfig() !== null}
        />
      ) : null}
      {mine?.submittedAt ? (
        <p className="rv-small ap-muted mb-4">
          Your own application is not shown to you here.
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="max-w-prose border-t border-(--ap-hairline) py-12">
          {mine?.submittedAt ? 'Nobody else' : 'Nobody'} has submitted an
          application yet. Each one shows here as soon as it is submitted;
          drafts stay private.
        </p>
      ) : (
        <ApplicantList
          items={items}
          stageLabels={stageLabels(cycle)}
          isAdmin={isAdmin}
        />
      )}
    </ReviewShell>
  );
}
