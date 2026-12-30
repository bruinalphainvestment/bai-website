import type { Metadata } from 'next';

import { requireAdmin } from '@/lib/portal/access';
import { listOfficers } from '@/lib/portal/data/officers';

import { ReviewShell } from '../_components/review-shell';
import { OfficerManager } from './_components/officer-manager';

export const metadata: Metadata = { title: 'Officers | Review' };

export default async function OfficersPage() {
  const viewer = await requireAdmin();
  const officers = await listOfficers(viewer);
  return (
    <ReviewShell viewer={viewer} active="officers">
      <h1 className="ap-display rv-title">Officers</h1>
      <p className="mt-2 mb-6 max-w-[68ch]">
        Reviewers read applications, score them, and change stages. Admins also
        release decisions and manage officers.
      </p>
      <OfficerManager
        officers={officers}
        myEmail={viewer.email}
        userId={viewer.userId}
      />
    </ReviewShell>
  );
}
