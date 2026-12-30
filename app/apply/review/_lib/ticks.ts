/**
 * The applicants an officer ticked, to move or to release them together. A tick
 * is an applicant and a stage: when the page updates and the stage is another
 * one, acting on the tick would undo what another officer did, so it goes.
 */
import type { Stage } from '@/lib/portal/types';

type Applicant = { id: string; stage: Stage };

export type Ticks<Item extends Applicant> = {
  /** By id: the applicant as they were when the officer ticked them. */
  ticked: ReadonlyMap<string, Item>;
  /** Ticked, and then moved by someone else or no longer on the page. */
  dropped: Item[];
};

export const NO_TICKS: Ticks<never> = {
  ticked: new Map<string, never>(),
  dropped: [],
};

/** Ticks these applicants, or takes their ticks away. Ticked again is not dropped. */
export function withTicks<Item extends Applicant>(
  ticks: Ticks<Item>,
  items: Item[],
  isTicked: boolean,
): Ticks<Item> {
  const ticked = new Map(ticks.ticked);
  for (const item of items) {
    if (isTicked) ticked.set(item.id, item);
    else ticked.delete(item.id);
  }
  return { ticked, dropped: ticks.dropped.filter(({ id }) => !ticked.has(id)) };
}

/** `items` is everyone as they are now. The same object when every tick still holds. */
export function dropStale<Item extends Applicant>(
  ticks: Ticks<Item>,
  items: Item[],
): Ticks<Item> {
  const { ticked, dropped } = ticks;
  if (ticked.size === 0) return ticks;
  const stageNow = new Map(items.map(({ id, stage }) => [id, stage]));
  const stale = [...ticked.values()].filter(
    ({ id, stage }) => stageNow.get(id) !== stage,
  );
  if (stale.length === 0) return ticks;
  return withTicks({ ticked, dropped: [...dropped, ...stale] }, stale, false);
}

/** For the server, which changes nothing when the stage is another one by then. */
export function toSeenStages(items: Applicant[]) {
  return items.map(({ id, stage }) => ({ applicationId: id, stage }));
}
