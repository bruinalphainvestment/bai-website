'use client';

import { useEffect, useRef, useState } from 'react';

import { isEmpty } from '@/lib/portal/form/answers';
import { count, pacificMoment } from '@/lib/portal/format';
import type { FieldErrors, FormSection } from '@/lib/portal/types';

import { AnswerList } from '../../_components/answer-list';
import { Link } from '../../_components/link';
import type { DraftState, SubmitOutcome } from '../_lib/draft-store';
import type { Step } from './step-nav';

/** Beside the button, for as long as it hasn't gone through. */
const SUBMIT_TROUBLE: Partial<Record<SubmitOutcome, string>> = {
  merged:
    'These answers have not been submitted, because changes from another tab or device were added. Review them, then submit again.',
  clash:
    'These answers have not been submitted. Review the ones you kept, then submit again.',
  formChanged:
    'These answers have not been submitted, because the form was updated. Reload the page, review your answers, then submit again.',
  blocked:
    'These answers could not be submitted. See the message at the bottom of the page.',
  unreachable:
    'Your submission could not be confirmed. Check your connection, then submit again; this does not create a duplicate.',
  uploading: 'A file is still uploading. Submit after it finishes.',
};

export function ReviewStep({
  sections,
  closesAt,
  state,
  problems,
  hasChanges,
  onGo,
  onSubmit,
  onDiscard,
}: {
  sections: FormSection[];
  closesAt: string | null;
  state: DraftState;
  problems: FieldErrors;
  /** Since it was submitted. */
  hasChanges: boolean;
  onGo: (step: Step, questionKey?: string) => void;
  onSubmit: () => Promise<SubmitOutcome>;
  onDiscard: () => void;
}) {
  const [outcome, setOutcome] = useState<SubmitOutcome | null>(null);
  const missingRef = useRef<HTMLHeadingElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const { submission, submitting } = state;
  const isUpToDate = submission !== null && !hasChanges;

  // The dialog took focus with it. Submitting is what they were doing.
  const isChoosing = state.clashes !== null;
  const mustSubmitAgain = outcome === 'clash' && !isChoosing;
  useEffect(() => {
    if (mustSubmitAgain) submitRef.current?.focus();
  }, [mustSubmitAgain]);

  const all = { ...problems, ...state.serverErrors };
  // An optional file that got lost is mentioned, but they can do without it.
  const missing = sections.flatMap((section, index) =>
    section.questions
      .filter(
        ({ key }) =>
          problems[key] || (all[key] && !isEmpty(state.answers[key])),
      )
      .map((question) => ({ question, step: index })),
  );

  // The bottom of the page says it once saving has stopped, and nothing else
  // here is still true by then.
  const isStopped = state.block !== null;
  const trouble =
    outcome && isStopped === (outcome === 'blocked') && !isChoosing
      ? SUBMIT_TROUBLE[outcome]
      : undefined;
  const canEdit =
    state.block === 'closed'
      ? ''
      : closesAt
        ? `You can edit and resubmit until ${pacificMoment(closesAt)}.`
        : 'You can edit and resubmit while applications are open.';

  async function handleSubmit() {
    setOutcome(null);
    const next = missing.length > 0 ? 'invalid' : await onSubmit();
    setOutcome(next);
    if (next === 'invalid') {
      requestAnimationFrame(() => {
        missingRef.current?.focus({ preventScroll: true });
        missingRef.current?.scrollIntoView({ block: 'center' });
      });
    }
  }

  return (
    <div>
      <h1 id="step-heading" tabIndex={-1} className="ap-display ap-title">
        {isUpToDate ? 'Submitted application' : 'Review your application'}
      </h1>
      {isUpToDate ? (
        <p className="ap-muted mt-4">
          Submitted {pacificMoment(submission.submittedAt)}.
        </p>
      ) : null}

      {missing.length > 0 ? (
        <section className="ap-notice mt-8" data-tone="bad">
          <h2
            ref={missingRef}
            tabIndex={-1}
            className="scroll-mt-24 font-semibold"
          >
            {count(missing.length, 'question')} must be completed or corrected
            before you submit
          </h2>
          <ul className="mt-1">
            {missing.map(({ question, step }) => (
              <li key={question.key}>
                <button
                  type="button"
                  className="ap-text-button py-1 leading-snug font-normal underline decoration-1"
                  onClick={() => onGo(step, question.key)}
                >
                  {question.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-10 grid gap-10">
        {sections.map((section, index) => (
          <section key={section.key}>
            <div className="mb-2 flex items-baseline justify-between gap-6">
              <h2 className="ap-display ap-subtitle">{section.title}</h2>
              <button
                type="button"
                className="ap-text-button"
                onClick={() => onGo(index)}
              >
                Edit<span className="sr-only"> {section.title}</span>
              </button>
            </div>
            <AnswerList
              questions={section.questions}
              answers={state.answers}
              files={state.files}
              problems={all}
              onFix={(key) => onGo(index, key)}
            />
          </section>
        ))}
      </div>

      <div className="mt-10 border-t border-navy pt-8">
        {isUpToDate ? (
          <>
            <p className="max-w-[56ch]">
              Officers have this version. {canEdit}
            </p>
            <Link href="/status" className="ap-button mt-6">
              View application status
            </Link>
          </>
        ) : (
          <>
            <p className="max-w-[56ch]">
              {!submission
                ? canEdit
                : state.block === 'closed'
                  ? `Officers have the version you submitted on ${pacificMoment(submission.submittedAt)}.`
                  : `Officers have the version you submitted on ${pacificMoment(submission.submittedAt)}. Resubmit to replace it.`}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3">
              <button
                ref={submitRef}
                type="button"
                className="ap-button max-[26rem]:w-full"
                disabled={submitting || state.block !== null}
                aria-describedby="submit-trouble"
                onClick={handleSubmit}
              >
                {submitting
                  ? 'Submitting'
                  : submission
                    ? 'Resubmit application'
                    : 'Submit application'}
              </button>
              {submission ? <Discard onDiscard={onDiscard} /> : null}
            </div>
            <div id="submit-trouble" role="alert">
              {trouble ? (
                <p className="ap-field-error mt-5 max-w-[56ch]">{trouble}</p>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Asks once, because what they changed can't be brought back. */
function Discard({ onDiscard }: { onDiscard: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        className="ap-text-button"
        onClick={() => setAsking(true)}
      >
        Discard changes
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-x-5">
      <span>Restore the version you submitted?</span>
      <button
        type="button"
        autoFocus
        className="ap-text-button"
        onClick={onDiscard}
      >
        Restore version
      </button>
      <button
        type="button"
        className="ap-text-button"
        onClick={() => setAsking(false)}
      >
        Keep changes
      </button>
    </span>
  );
}
