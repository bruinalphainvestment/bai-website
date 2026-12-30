'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { REVIEW_ROUNDS, type ReviewRound } from '@/lib/portal/types';

import { useUnsaved } from '../../_components/use-unsaved';
import { queryToHash } from '../../_lib/list';
import type { RoundReviews } from '../../_lib/load';
import {
  findMissedSave,
  hasUnsaved,
  showOnScreen,
} from '../../_lib/review-store';
import { readSearchText, replaceAddress } from '../../_lib/search-text';
import { watchLeaving } from '../../_lib/shortcuts';
import { onShowRound } from '../../_lib/show-round';
import { ReviewPanel } from './review-panel';
import { useReview } from './use-review';

type Props = {
  resume: { url: string; filename: string } | null;
  userId: string;
  applicationId: string;
  reviews: Record<ReviewRound, RoundReviews>;
  initialRound: ReviewRound;
  isAdmin: boolean;
  /** What the applicant wrote. */
  answers: React.ReactNode;
  /** Stage, emails and history, under the review. */
  children: React.ReactNode;
};

/**
 * Three columns on a wide screen: resume, answers, review. A laptop gets two,
 * with a switch between answers and review next to the resume. A phone gets
 * one, with the same switch, and opens the resume in its own tab.
 */
export function Workspace({
  resume,
  userId,
  applicationId,
  reviews,
  initialRound,
  isAdmin,
  answers,
  children,
}: Props) {
  const [tab, setTab] = useState<'answers' | 'review'>('answers');
  const [round, setRound] = useState(initialRound);
  const target = { userId, applicationId, round };
  const { entry } = useReview(target, reviews[round].mine);

  // The page can come from before a save that this tab made.
  const router = useRouter();
  const isUnsaved = useUnsaved();
  const askedFor = useRef('');
  useEffect(() => {
    // Asked again, because a draft may have been picked up since the render.
    if (isUnsaved || hasUnsaved()) return;
    const missed = REVIEW_ROUNDS.flatMap((one) => {
      const review = { userId, applicationId, round: one };
      return findMissedSave(review, reviews[one].mine) ?? [];
    }).join();
    // Once for each save, in case the next page comes without it too.
    if (!missed || missed === askedFor.current) return;
    askedFor.current = missed;
    router.refresh();
  }, [isUnsaved, reviews, userId, applicationId, router]);

  const changeRound = useCallback((next: ReviewRound) => {
    setRound(next);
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

  const isHidden = useSyncExternalStore(
    subscribeToResume,
    isResumeHidden,
    () => false,
  );
  const hasPane = resume !== null && !isHidden;
  // From this width on, answers and review are side by side with no switch.
  const layout = hasPane
    ? {
        columns:
          'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_21rem]',
        contents: 'xl:contents',
        noSwitch: 'xl:hidden',
        hidden: 'max-xl:hidden',
        rail: 'rv-rail-xl',
      }
    : {
        columns: 'lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-x-12',
        contents: 'lg:contents',
        noSwitch: 'lg:hidden',
        hidden: 'max-lg:hidden',
        rail: 'rv-rail-lg',
      };

  return (
    <div className={`grid gap-x-8 ${layout.columns}`}>
      {hasPane ? (
        <section aria-label="Resume" className="max-lg:hidden">
          <div className="rv-resume">
            <div className="flex items-center justify-between gap-4 pb-1">
              <a
                href={resume.url}
                target="_blank"
                rel="noopener"
                className="rv-link rv-small min-w-0"
              >
                <span className="truncate">{resume.filename}</span>
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <button
                type="button"
                className="rv-link rv-small shrink-0 gap-1.5"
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

      <div className={`min-w-0 ${layout.contents}`}>
        <div
          role="group"
          aria-label="Show"
          className={`rv-tabs ${layout.noSwitch}`}
        >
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
            My review
            {/* A score given with a number key shows even when the panel doesn't. */}
            {entry.status === 'failed'
              ? ': not saved'
              : entry.otherScore !== undefined || entry.isMerged
                ? ': check it'
                : entry.score !== null
                  ? `: ${entry.score}`
                  : null}
          </button>
        </div>
        <div
          className={`min-w-0 pt-4 ${tab === 'answers' ? '' : layout.hidden}`}
        >
          {resume && isHidden ? (
            <button
              type="button"
              className="rv-link mb-2 gap-1.5 max-lg:hidden"
              onClick={() => setResumeHidden(false)}
            >
              <PanelLeftOpen size={16} aria-hidden />
              Show resume
            </button>
          ) : null}
          {answers}
        </div>
        <div className={`min-w-0 ${tab === 'review' ? '' : layout.hidden}`}>
          <div className={`rv-rail ${layout.rail}`}>
            <ReviewPanel
              target={target}
              reviews={reviews[round]}
              isAdmin={isAdmin}
              onRoundChange={changeRound}
            />
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Whether the officer put the resume away, from one applicant to the next ─

const RESUME_KEY = 'bai-review-resume';
const resumeListeners = new Set<() => void>();

function subscribeToResume(listener: () => void): () => void {
  resumeListeners.add(listener);
  return () => resumeListeners.delete(listener);
}

function isResumeHidden(): boolean {
  try {
    return localStorage.getItem(RESUME_KEY) === 'hidden';
  } catch {
    return false;
  }
}

function setResumeHidden(isHidden: boolean): void {
  try {
    localStorage.setItem(RESUME_KEY, isHidden ? 'hidden' : 'shown');
  } catch {
    // Storage is off, so it stays as it was.
  }
  for (const listener of resumeListeners) listener();
}
