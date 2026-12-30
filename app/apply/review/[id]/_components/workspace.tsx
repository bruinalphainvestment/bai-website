'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import { useRefreshFor } from '../../_components/use-refresh-for';
import { queryToHash } from '../../_lib/list';
import type { RoundReviews } from '../../_lib/load';
import {
  findMissedSave,
  showOnScreen,
  type ReviewEntry,
} from '../../_lib/review-store';
import { readSearchText, replaceAddress } from '../../_lib/search-text';
import { watchLeaving } from '../../_lib/shortcuts';
import { onShowRound } from '../../_lib/show-round';
import type { UnscoredIds } from '../_lib/progress';
import { useQueue } from './next-unscored';
import { ReviewPanel } from './review-panel';
import type { ListPlace } from './use-list-order';
import { useResumePane } from './use-resume-pane';
import { useReview } from './use-review';

type Props = {
  resume: { url: string; filename: string } | null;
  userId: string;
  place: ListPlace;
  /** Who this officer has not scored. */
  unscoredIds: UnscoredIds;
  /** When the server started to read those. */
  idsReadAt: string;
  reviews: Record<ReviewRound, RoundReviews>;
  initialRound: ReviewRound;
  /** Nobody is asked to score this applicant any more. */
  isDecided: boolean;
  isAdmin: boolean;
  /** What the applicant wrote. */
  answers: React.ReactNode;
  /** Stage, emails and history, under the review. */
  children: React.ReactNode;
};

/** A score given with a number key shows on the switch even when the panel doesn't. */
function summarize(entry: ReviewEntry): string | null {
  if (entry.status === 'failed') return ': not saved';
  if (entry.otherScore !== undefined || entry.isMerged) {
    return ': needs attention';
  }
  return entry.score === null ? null : `: ${entry.score}`;
}

/**
 * Three columns on a wide screen: resume, answers, review. A laptop gets two,
 * with a switch between answers and review next to the resume. A phone gets
 * one, with the same switch, and opens the resume in its own tab. Where there is
 * a switch, the scores stay at the bottom of the screen. All of it is in
 * `applicant.css`, so that nothing loads twice when the width changes.
 */
export function Workspace({
  resume,
  userId,
  place,
  unscoredIds,
  idsReadAt,
  reviews,
  initialRound,
  isDecided,
  isAdmin,
  answers,
  children,
}: Props) {
  const applicationId = place.id;
  const [tab, setTab] = useState<'answers' | 'review'>('answers');
  const [round, setRound] = useState(initialRound);
  const [hasPickedRound, setHasPickedRound] = useState(false);
  const target = { userId, applicationId, round };
  const { entry } = useReview(target, reviews[round].mine);
  const queue = useQueue(userId, place, unscoredIds, idsReadAt);

  const findMissedSaves = useCallback(
    () =>
      REVIEW_ROUNDS.flatMap((one) => {
        const review = { userId, applicationId, round: one };
        return findMissedSave(review, reviews[one].mine) ?? [];
      }).join(),
    [reviews, userId, applicationId],
  );
  useRefreshFor(findMissedSaves);

  const changeRound = useCallback((next: ReviewRound) => {
    setRound(next);
    setHasPickedRound(true);
    // In the URL so that a reload stays here. Next keeps its own state in step.
    const params = new URLSearchParams(window.location.search);
    params.set('round', next);
    params.delete('reveal');
    replaceAddress(`?${params}${queryToHash(readSearchText())}`);
  }, []);
  useEffect(
    () =>
      onShowRound((next) => {
        changeRound(next);
        setTab('review');
      }),
    [changeRound],
  );
  useEffect(
    () => showOnScreen({ userId, applicationId, round }),
    [userId, applicationId, round],
  );
  useEffect(() => watchLeaving(), []);

  const [isResumeHidden, setResumeHidden] = useResumePane();
  const hasPane = resume !== null && !isResumeHidden;

  return (
    <div className="rv-work" data-pane={hasPane || undefined} data-tab={tab}>
      {hasPane ? (
        <section aria-label="Resume" className="max-lg:hidden">
          <div className="rv-resume">
            <div className="flex items-center justify-between gap-4">
              <a
                href={resume.url}
                target="_blank"
                rel="noopener"
                title="Open in a new tab"
                className="rv-plain rv-small truncate"
              >
                {resume.filename}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <button
                type="button"
                className="rv-tool"
                onClick={() => setResumeHidden(true)}
              >
                <PanelLeftClose size={16} aria-hidden />
                Hide resume
              </button>
            </div>
            <iframe
              // Lazy, so a phone never downloads what it doesn't show.
              loading="lazy"
              src={`${resume.url}#navpanes=0&view=FitH`}
              title={`Resume: ${resume.filename}`}
            />
          </div>
        </section>
      ) : null}

      <div className="rv-main">
        <div role="group" aria-label="Show" className="rv-tabs">
          <button
            type="button"
            aria-pressed={tab === 'answers'}
            onClick={() => setTab('answers')}
          >
            Answers
          </button>
          <button
            type="button"
            aria-pressed={tab === 'review'}
            onClick={() => setTab('review')}
          >
            Your review{summarize(entry)}
          </button>
        </div>
        <div className="rv-reading">
          {resume && isResumeHidden ? (
            <button
              type="button"
              className="rv-tool max-lg:hidden"
              onClick={() => setResumeHidden(false)}
            >
              <PanelLeftOpen size={16} aria-hidden />
              Show resume
            </button>
          ) : null}
          {answers}
        </div>
        <div className="rv-rail">
          <ReviewPanel
            target={target}
            reviews={reviews[round]}
            queue={queue}
            hasScoreKeys={!isDecided || hasPickedRound}
            isAdmin={isAdmin}
            onRoundChange={changeRound}
          />
          <div className="rv-review-part rv-rail-more">{children}</div>
        </div>
      </div>
    </div>
  );
}
