import 'server-only';

import type { OfficerViewer } from '@/lib/portal/access';
import {
  getApplication,
  listApplications,
  listFacts,
  type ApplicationDetail,
} from '@/lib/portal/data/applicants';
import type { MyReview } from '@/lib/portal/data/review';
import { factsText } from '@/lib/portal/form/facts';
import { recordOf } from '@/lib/portal/record';
import {
  REVIEW_ROUNDS,
  type FormSection,
  type ReviewRound,
} from '@/lib/portal/types';

import { describeHistory, type HistoryEntry } from './history';
import type { ListItem } from './list';
import { shownRound, type RoundView } from './rounds';

/**
 * What an officer's browser is sent. Officers score before they see what others
 * gave, so a hidden score, average or note is dropped here, on the server.
 */

/**
 * Every submitted application of a cycle. Only an admin may ask for all averages.
 * With the cycle's `sections`, each has the answers those mark for the list.
 */
export async function loadList(
  viewer: OfficerViewer,
  cycleId: string,
  options: { showAverages: boolean; sections?: FormSection[] },
): Promise<ListItem[]> {
  const showAll = options.showAverages && viewer.officer === 'admin';
  const [items, facts] = await Promise.all([
    listApplications(viewer, cycleId),
    listFacts(viewer, cycleId, options.sections ?? []),
  ]);
  return items.map((item) => ({
    ...item,
    facts: factsText(facts.get(item.id) ?? []),
    rounds: recordOf(REVIEW_ROUNDS, (round): RoundView => {
      const { scores, average, myScore } = item.rounds[round];
      const isHidden = scores > 0 && myScore === null && !showAll;
      return {
        myScore,
        scores,
        average: isHidden ? null : average,
        isHidden,
      };
    }),
  }));
}

export type OtherReview = {
  id: string;
  name: string;
  score: number | null;
  notes: string;
};

export type RoundReviews = {
  mine: MyReview | null;
  othersCount: number;
  /** Null while they are hidden from this officer. */
  others: OtherReview[] | null;
};

export type Detail = Omit<
  ApplicationDetail,
  'rounds' | 'reviews' | 'events'
> & {
  reviews: Record<ReviewRound, RoundReviews>;
  history: HistoryEntry[];
  /** The round the list shows, for the page to open on. */
  shownRound: ReviewRound;
};

/** One submitted application, or null. `reveal` works for an admin only. */
export async function loadDetail(
  viewer: OfficerViewer,
  id: string,
  options: { reveal: ReviewRound | null },
): Promise<Detail | null> {
  const application = await getApplication(viewer, id);
  if (!application) return null;
  // Averages and the scores inside events must not travel with the rest.
  const { rounds, reviews, events, ...rest } = application;

  return {
    ...rest,
    shownRound: shownRound({ stage: rest.stage, rounds }),
    history: describeHistory(events, reviews),
    reviews: recordOf(REVIEW_ROUNDS, (round): RoundReviews => {
      const inRound = reviews.filter((review) => review.round === round);
      const mine = inRound.find(
        ({ reviewerEmail }) => reviewerEmail === viewer.email,
      );
      const others = inRound.filter(
        ({ reviewerEmail, score, notes }) =>
          reviewerEmail !== viewer.email && (score !== null || notes !== ''),
      );
      const isVisible =
        others.length === 0 ||
        (mine?.score ?? null) !== null ||
        (options.reveal === round && viewer.officer === 'admin');
      return {
        mine: mine
          ? { score: mine.score, notes: mine.notes, updatedAt: mine.updatedAt }
          : null,
        othersCount: others.length,
        others: isVisible
          ? others.map(({ id: reviewId, reviewerName, score, notes }) => ({
              id: reviewId,
              name: reviewerName,
              score,
              notes,
            }))
          : null,
      };
    }),
  };
}
