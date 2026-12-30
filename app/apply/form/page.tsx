import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { requireViewer } from '@/lib/portal/access';
import { getOrCreateDraft } from '@/lib/portal/data/applications';
import { cycleState } from '@/lib/portal/form/cycle-state';
import { loadCurrentCycle } from '@/lib/portal/form/current';
import { loadPortal } from '@/lib/portal/form/load';

import { ApplicationForm } from './_components/application-form';
import { formIdOf } from './_lib/answer-write';

export const metadata: Metadata = {
  title: 'Your application | Bruin Alpha Investment at UCLA',
};

export default async function FormPage() {
  const viewer = await requireViewer();
  // Read fresh, like a save does. A cached form could differ from the one saves
  // are checked against, and reloading would not fix it.
  const [{ landing }, cycle] = await Promise.all([
    loadPortal(),
    loadCurrentCycle(),
  ]);
  const now = new Date();
  if (!cycle || cycleState(cycle, now) === 'upcoming') redirect('/');
  if (cycleState(cycle, now) === 'closed') redirect('/status');

  const application = await getOrCreateDraft(viewer, cycle);
  if (!application) redirect('/status');

  const { id, title, closesAt, intro, sections, confirmation } = cycle;
  return (
    <ApplicationForm
      source={{
        cycle: { id, title, closesAt, intro, sections, confirmation },
        account: viewer.userId,
        formId: formIdOf(sections),
        application,
        loadedAt: now.toISOString(),
      }}
      contactEmail={landing.contactEmail}
    />
  );
}
