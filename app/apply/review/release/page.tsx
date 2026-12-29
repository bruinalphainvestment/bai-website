import type { Metadata } from 'next';

import { requireAdmin } from '@/lib/portal/access';
import { emailConfig } from '@/lib/portal/env';
import { loadPortal } from '@/lib/portal/form/load';
import { STAGES } from '@/lib/portal/types';

import { EmailNotice } from '../_components/email-notice';
import { ReviewShell } from '../_components/review-shell';
import { findUndelivered } from '../_lib/emails';
import { isReleased } from '../_lib/list';
import { loadList } from '../_lib/load';
import { stageLabels } from '../_lib/stages';
import { ReleaseForm } from './_components/release-form';

export const metadata: Metadata = {
  title: 'Release decisions | Review',
  robots: { index: false, follow: false },
};

/** Emails go out after the release answers, in a batch that ends inside a minute. */
export const maxDuration = 60;

export default async function ReleasePage() {
  const viewer = await requireAdmin();
  const { cycle } = await loadPortal();
  const items = cycle
    ? await loadList(viewer, cycle.id, { showAverages: false })
    : [];
  const labels = stageLabels(cycle);
  const isEmailSetUp = emailConfig() !== null;

  const groups = STAGES.flatMap((stage) => {
    const waiting = items
      .filter((item) => item.stage === stage && !isReleased(item))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ id, name, email, releasedStage }) => ({
        id,
        name,
        email,
        sees: releasedStage ? labels[releasedStage] : null,
      }));
    return cycle && waiting.length > 0
      ? [{ stage, copy: cycle.stages[stage], people: waiting }]
      : [];
  });

  return (
    <ReviewShell viewer={viewer} active="release">
      <h1 className="ap-display rv-title">Release decisions</h1>
      <p className="mt-2 mb-6 max-w-[68ch]">
        Applicants see a new stage only when you release it here.{' '}
        {isEmailSetUp
          ? 'Each one also gets an email that says there is news, without saying what it is.'
          : 'Email is not set up on this site yet, so nobody is emailed. They see it when they sign in.'}
      </p>
      <EmailNotice
        undelivered={findUndelivered(items)}
        isEmailSetUp={isEmailSetUp}
      />
      <ReleaseForm groups={groups} isEmailSetUp={isEmailSetUp} />
    </ReviewShell>
  );
}
