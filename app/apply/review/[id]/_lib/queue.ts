/**
 * Which applicants this officer still has to score, and who comes next. The
 * browser gets ids only: no score, and nothing about what other officers did.
 */
import { recordOf } from '@/lib/portal/record';
import { roundFor } from '@/lib/portal/stages';
import { REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import type { ListItem } from '../../_lib/list';
import type { ReviewEntry } from '../../_lib/review-store';
import { isUnscored } from '../../_lib/rounds';

/** By the round each applicant is in. Applicants with a decision are in none. */
export type UnscoredIds = Record<ReviewRound, string[]>;

export function unscoredByRound(
  items: Pick<ListItem, 'id' | 'stage' | 'rounds'>[],
): UnscoredIds {
  const unscored = items.filter(isUnscored);
  return recordOf(REVIEW_ROUNDS, (round) =>
    unscored
      .filter(({ stage }) => roundFor(stage) === round)
      .map(({ id }) => id),
  );
}

/** A save this close to the moment the ids were read may be just too late for them. */
const MARGIN_MS = 10_000;

/**
 * Whether this tab has a score that counts although the ids lack it. One that
 * isn't stored yet always does. A stored one does until newer ids are here:
 * those know it, or know that it was cleared on another device.
 */
export function isScoredHere(
  local: Pick<ReviewEntry, 'score' | 'status' | 'savedAt'> | null,
  /** When the server started to read the ids. */
  idsReadAt: string,
): boolean {
  if (!local || local.score === null) return false;
  return (
    local.status !== 'saved' ||
    Date.parse(local.savedAt ?? '') > Date.parse(idsReadAt) - MARGIN_MS
  );
}

/** The first one after `id` in the list, going on from its start. Never `id` itself. */
export function nextAfter(
  order: string[],
  unscored: string[],
  id: string,
): string | null {
  const start = order.indexOf(id) + 1;
  const following = [...order.slice(start), ...order.slice(0, start)];
  return (
    following.find((other) => other !== id && unscored.includes(other)) ?? null
  );
}

/** This round, and then the others in turn. */
function roundsFrom(round: ReviewRound | null): ReviewRound[] {
  const start = round ? REVIEW_ROUNDS.indexOf(round) : 0;
  return [...REVIEW_ROUNDS.slice(start), ...REVIEW_ROUNDS.slice(0, start)];
}

export type QueueState = {
  next: { id: string; round: ReviewRound } | null;
  /** In this round, with the applicant on the page. */
  left: number;
};

/**
 * An officer scores one round at a time. Someone who is moved to another stage
 * leaves the queue, and the next round starts only when this one has nobody
 * else left.
 */
export function readQueue(
  place: {
    /** The applicant on the page. */
    id: string;
    /** The list, in order. */
    ids: string[];
    /** Null when the officer started with someone who has a decision. */
    round: ReviewRound | null;
    /** The list has one stage, so no other round follows. */
    isOneRound: boolean;
  },
  unscoredIds: UnscoredIds,
  hasScoreHere: (id: string, round: ReviewRound) => boolean,
): QueueState {
  const { id, ids, round, isOneRound } = place;
  const leftIn = (one: ReviewRound) => {
    const unscored = new Set(
      unscoredIds[one].filter((other) => !hasScoreHere(other, one)),
    );
    return ids.filter((other) => unscored.has(other));
  };
  const left = round ? leftIn(round).length : 0;
  for (const one of isOneRound ? [round] : roundsFrom(round)) {
    const next = one && nextAfter(ids, leftIn(one), id);
    if (next) return { next: { id: next, round: one }, left };
  }
  return { next: null, left };
}
