import type { ApplicationDetail, Review } from '@/lib/portal/data/applicants';
import {
  REVIEW_ROUNDS,
  STAGES,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

/** One line of an application's history. Says that someone scored, never the score. */
export type HistoryEntry = {
  id: string;
  at: string;
  /** Null for the applicant. */
  actor: string | null;
} & (
  | { type: 'submit' | 'resubmit' }
  | { type: 'review'; round: ReviewRound }
  | { type: 'stage' | 'release'; from: Stage | null; to: Stage }
  | { type: 'emailRetry' }
);

function asStage(value: unknown): Stage | null {
  return STAGES.find((stage) => stage === value) ?? null;
}

type Event = ApplicationDetail['events'][number];

function toEntry(event: Event, actorName: string): HistoryEntry | null {
  const base = { id: event.id, at: event.createdAt, actor: actorName };
  switch (event.type) {
    case 'submit':
    case 'resubmit':
      return { ...base, actor: null, type: event.type };
    case 'review': {
      const round = REVIEW_ROUNDS.find((known) => known === event.data.round);
      return round ? { ...base, type: 'review', round } : null;
    }
    case 'stage':
    case 'release': {
      const to = asStage(event.data.to);
      return to
        ? { ...base, type: event.type, from: asStage(event.data.from), to }
        : null;
    }
    case 'emailRetry':
      return { ...base, type: 'emailRetry' };
    default:
      return null;
  }
}

/**
 * Newest first. Reviews save themselves while someone types, and every save is
 * an event, so an officer's saves in one round become a single line.
 */
export function describeHistory(
  events: Event[],
  reviews: Pick<Review, 'reviewerEmail' | 'reviewerName'>[],
): HistoryEntry[] {
  const names = new Map(
    reviews.map(({ reviewerEmail, reviewerName }) => [
      reviewerEmail,
      reviewerName,
    ]),
  );
  const reviewed = new Set<string>();
  return events.flatMap((event) => {
    const entry = toEntry(event, names.get(event.actor) ?? event.actor);
    if (!entry) return [];
    if (entry.type === 'review') {
      const key = `${event.actor}/${entry.round}`;
      if (reviewed.has(key)) return [];
      reviewed.add(key);
    }
    return [entry];
  });
}
