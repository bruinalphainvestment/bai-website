'use client';

import { motion, MotionConfig } from 'motion/react';
import { useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { validateAnswers } from '@/lib/portal/form/validate';
import type { FormSection } from '@/lib/portal/types';

import { pacificDay, pacificMoment, pacificTime } from '../../_components/format';
import { DraftStore, hasUnsubmittedChanges } from '../_lib/draft-store';
import type { FormCycle, MyApplication } from '../_lib/protocol';
import { ClashDialog } from './clash-dialog';
import { DoneStep } from './done-step';
import { fieldId } from './fields/shell';
import { Interruption } from './interruption';
import { ReviewStep } from './review-step';
import { SaveAnnouncer, SaveStatus } from './save-status';
import { SectionStep } from './section-step';
import { Rail, StepBar, stepLinks, type Step } from './step-nav';

function parseStep(value: string | null, sections: FormSection[]): Step | null {
  if (value === 'review' || value === 'done') return value;
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= sections.length
    ? number - 1
    : null;
}

function stepParam(step: Step): string {
  return typeof step === 'number' ? String(step + 1) : step;
}

export function ApplicationForm({
  cycle,
  application,
  account,
  formId,
  contactEmail,
  serverNow,
}: {
  cycle: FormCycle;
  application: MyApplication;
  account: string;
  formId: string;
  contactEmail: string;
  serverNow: string;
}) {
  const { sections } = cycle;
  const [store] = useState(
    () => new DraftStore(cycle, account, formId, application),
  );
  const state = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  useEffect(() => store.start(serverNow), [store, serverNow]);

  const problems = useMemo(
    () => validateAnswers(sections, state.answers, 'submit').errors,
    [sections, state.answers],
  );
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const { step, go } = useStep(sections, () =>
    startingStep(sections, application, problems),
  );
  const section = typeof step === 'number' ? sections[step] : undefined;
  const { submission } = state;
  // A bookmark of the confirmation, before there is anything to confirm.
  const shown: Step = step === 'done' && !submission ? 'review' : step;

  const goTo = useCallback(
    (next: Step, questionKey?: string) => {
      void store.flush();
      // Sent here to fix something, so show what is wrong.
      const key = questionKey && typeof next === 'number' && sections[next]?.key;
      if (key) setChecked((keys) => new Set(keys).add(key));
      go(next, questionKey);
    },
    [store, sections, go],
  );

  async function handleSubmit() {
    const outcome = await store.submit();
    if (outcome === 'submitted') go('done');
    return outcome;
  }

  const hasChanges = hasUnsubmittedChanges(state);
  const nav = {
    links: stepLinks(
      sections,
      state.answers,
      problems,
      !submission ? 'none' : hasChanges ? 'outdated' : 'current',
    ),
    current: shown,
    onGo: (next: Step) => goTo(next),
  };

  return (
    <MotionConfig reducedMotion="user">
      <StepBar {...nav}>
        <SaveStatus state={state} />
      </StepBar>
      <SaveAnnouncer state={state} />

      <div className="ap-form-grid">
        <Rail {...nav}>
          <SaveStatus state={state} onRetry={() => void store.retry()} />
          {cycle.closesAt ? (
            <p className="ap-muted mt-3">
              Closes {pacificDay(cycle.closesAt)} at{' '}
              {pacificTime(cycle.closesAt)}
            </p>
          ) : null}
        </Rail>

        <div className="min-w-0 pt-10 lg:pt-16">
          {state.mergedIn ? (
            <div className="ap-notice mb-10" role="status">
              <p>
                We brought in changes you made in another tab or on another
                device.
              </p>
              <button
                type="button"
                className="ap-text-button"
                onClick={store.dismissMerged}
              >
                OK
              </button>
            </div>
          ) : null}

          {submission && section ? (
            <SubmittedNotice
              submittedAt={submission.submittedAt}
              hasChanges={hasChanges}
              onReview={() => goTo('review')}
            />
          ) : null}

          <motion.div
            key={shown}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.165, 0.84, 0.44, 1] }}
          >
            {section && typeof step === 'number' ? (
              <SectionStep
                section={section}
                isFirst={step === 0}
                intro={cycle.intro}
                state={state}
                store={store}
                problems={problems}
                showProblems={checked.has(section.key)}
                onCheck={() =>
                  setChecked((keys) => new Set(keys).add(section.key))
                }
                onContinue={() =>
                  goTo(step + 1 < sections.length ? step + 1 : 'review')
                }
                onBack={step > 0 ? () => goTo(step - 1) : null}
              />
            ) : shown === 'done' && submission ? (
              <DoneStep
                cycle={cycle}
                submittedAt={submission.submittedAt}
                onEdit={() => goTo(0)}
              />
            ) : (
              <ReviewStep
                sections={sections}
                closesAt={cycle.closesAt}
                state={state}
                problems={problems}
                onGo={goTo}
                onSubmit={handleSubmit}
                onDiscard={store.discardChanges}
              />
            )}
          </motion.div>

          <Interruption
            state={state}
            store={store}
            contactEmail={contactEmail}
          />
        </div>
      </div>

      {state.clashes ? (
        <ClashDialog
          clashes={state.clashes}
          questions={sections.flatMap((each) => each.questions)}
          files={state.files}
          onResolve={store.resolveClashes}
        />
      ) : null}
    </MotionConfig>
  );
}

/** Back to where they left off: the first section that isn't finished. */
function startingStep(
  sections: FormSection[],
  application: MyApplication,
  problems: Record<string, string>,
): Step {
  if (application.submittedAt) return 'review';
  const unfinished = sections.findIndex((section) =>
    section.questions.some(({ key }) => problems[key]),
  );
  return unfinished === -1 ? 'review' : unfinished;
}

/** The step in the address bar, so Back works and a section can be linked to. */
function useStep(sections: FormSection[], start: () => Step) {
  const params = useSearchParams();
  const [initial] = useState(start);
  const step = parseStep(params.get('step'), sections) ?? initial;
  const target = useRef<string | null>(null);
  const isFirst = useRef(true);

  const go = useCallback((next: Step, questionKey?: string) => {
    target.current = questionKey ?? null;
    window.history.pushState(null, '', `/form?step=${stepParam(next)}`);
  }, []);

  useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false;
      return;
    }
    const field =
      target.current && document.getElementById(fieldId(target.current));
    target.current = null;
    if (field) {
      field.focus({ preventScroll: true });
      field.closest('[data-question]')?.scrollIntoView({ block: 'start' });
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById('step-heading')?.focus({ preventScroll: true });
  }, [step]);

  return { step, go };
}

function SubmittedNotice({
  submittedAt,
  hasChanges,
  onReview,
}: {
  submittedAt: string;
  hasChanges: boolean;
  onReview: () => void;
}) {
  return (
    <div className="ap-notice mb-10" role="status">
      {hasChanges ? (
        <>
          <p className="font-semibold">
            You have changes you haven’t resubmitted.
          </p>
          <p>
            The officers still have the version you submitted{' '}
            {pacificMoment(submittedAt)}.
          </p>
          <button type="button" className="ap-text-button" onClick={onReview}>
            Review and resubmit
          </button>
        </>
      ) : (
        <p>
          You submitted this application {pacificMoment(submittedAt)}. If you
          change something, submit it again.
        </p>
      )}
    </div>
  );
}
