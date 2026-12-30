import 'server-only';

import { and, asc, eq, inArray } from 'drizzle-orm';

import type { Tx } from '../db';
import { portalApplication } from '../db/schema';
import type { Stage, Viewer } from '../types';
import { reviewable } from './applicants';
import { isId } from './shared';

/**
 * Officers decide from a page that may be old, so what they move or release is
 * an application together with the stage they saw.
 */
export type SeenStage = { applicationId: string; stage: Stage };

export type LockedRow = Pick<
  typeof portalApplication.$inferSelect,
  'id' | 'stage' | 'releasedStage' | 'applicantEmail'
>;

/**
 * Locks these applications of one cycle until the transaction ends, and gives
 * each as it is now. `row` is undefined for one the viewer may not handle. An
 * application that is named twice counts once, with the stage named last.
 */
export async function lockSeen(
  tx: Tx,
  viewer: Viewer,
  cycleId: string,
  items: SeenStage[],
): Promise<(SeenStage & { row: LockedRow | undefined })[]> {
  const seen = new Map(
    items.map(({ applicationId, stage }) => [applicationId, stage]),
  );
  const ids = [...seen.keys()].filter(isId);
  const rows =
    ids.length === 0
      ? []
      : await tx
          .select({
            id: portalApplication.id,
            stage: portalApplication.stage,
            releasedStage: portalApplication.releasedStage,
            applicantEmail: portalApplication.applicantEmail,
          })
          .from(portalApplication)
          .where(
            and(
              reviewable(viewer),
              eq(portalApplication.cycleId, cycleId),
              inArray(portalApplication.id, ids),
            ),
          )
          // One order for everybody, so that two of these can't deadlock.
          .orderBy(asc(portalApplication.id))
          .for('update');
  const byId = new Map(rows.map((row) => [row.id, row]));
  return [...seen].map(([applicationId, stage]) => ({
    applicationId,
    stage,
    row: byId.get(applicationId.toLowerCase()),
  }));
}
