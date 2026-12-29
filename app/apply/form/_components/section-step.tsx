'use client';

import { useState } from 'react';

import { countWords } from '@/lib/portal/form/validate';
import type { FieldErrors, FormSection, Question } from '@/lib/portal/types';

import { isEmpty } from '../../_components/answers';
import { count } from '../../_components/format';
import { ArrowIcon } from '../../_components/icons';
import type { DraftState, DraftStore } from '../_lib/draft-store';
import { fieldId } from './fields/shell';
import { QuestionField } from './question-field';

/** Mistakes worth pointing out as soon as someone leaves the field. */
function isWorthSayingEarly(question: Question, state: DraftState): boolean {
  const value = state.answers[question.key];
  if (isEmpty(value) || typeof value !== 'string') return false;
  switch (question.type) {
    case 'email':
    case 'phone':
    case 'url':
    case 'number':
      return true;
    case 'shortText':
    case 'longText':
      return question.maxWords !== null && countWords(value) > question.maxWords;
    default:
      return false;
  }
}

export function SectionStep({
  section,
  isFirst,
  intro,
  state,
  store,
  problems,
  showProblems,
  onCheck,
  onContinue,
  onBack,
}: {
  section: FormSection;
  isFirst: boolean;
  intro: string | null;
  state: DraftState;
  store: DraftStore;
  problems: FieldErrors;
  /** They tried to move on, so every problem here is shown. */
  showProblems: boolean;
  onCheck: () => void;
  onContinue: () => void;
  onBack: (() => void) | null;
}) {
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const { questions } = section;
  const uploading = questions.some(
    ({ key }) => state.uploads[key] && state.uploads[key].progress !== null,
  );
  const wrong = questions.filter(
    ({ key }) =>
      (problems[key] || state.serverErrors[key]) &&
      // An upload on its way is as good as an answer.
      !(state.uploads[key] && state.uploads[key].progress !== null),
  );

  function handleContinue() {
    const [first] = wrong;
    if (!first) {
      onContinue();
      return;
    }
    onCheck();
    // The errors have to be on the page before focus lands beside one.
    requestAnimationFrame(() => {
      const field = document.getElementById(fieldId(first.key));
      field?.focus({ preventScroll: true });
      (field?.closest('[data-question]') ?? field)?.scrollIntoView({
        block: 'start',
      });
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        handleContinue();
      }}
    >
      {isFirst && intro ? (
        <p className="ap-lead ap-prose mb-10 max-w-[56ch]">{intro}</p>
      ) : null}
      <h1 id="step-heading" tabIndex={-1} className="ap-display ap-title">
        {section.title}
      </h1>
      {section.description ? (
        <p className="ap-muted ap-prose mt-4 max-w-[60ch]">
          {section.description}
        </p>
      ) : null}

      <div className="mt-10 grid gap-12">
        {questions.map((question) => {
          const { key } = question;
          const early = left.has(key) && isWorthSayingEarly(question, state);
          const error =
            state.serverErrors[key] ??
            (showProblems || early ? problems[key] : undefined) ??
            null;
          return (
            <div key={key} data-question className="scroll-mt-20 lg:scroll-mt-8">
              <QuestionField
                question={question}
                state={state}
                store={store}
                error={error}
                announceError={!showProblems}
                onBlur={() => setLeft((keys) => new Set(keys).add(key))}
              />
            </div>
          );
        })}
      </div>

      <div className="mt-14 border-t border-[var(--ap-hairline)] pt-8">
        <div className="flex flex-col-reverse gap-x-8 gap-y-3 min-[26rem]:flex-row min-[26rem]:items-center">
          {onBack ? (
            <button
              type="button"
              className="ap-text-button self-center"
              onClick={onBack}
            >
              Back
            </button>
          ) : null}
          <button type="submit" className="ap-button">
            Continue
            <ArrowIcon />
          </button>
        </div>
        <div role="status">
          {showProblems && wrong.length > 0 ? (
            <p className="mt-5">
              {count(wrong.length, 'question')} in this section still{' '}
              {wrong.length === 1 ? 'needs' : 'need'} your attention.{' '}
              <button
                type="button"
                className="ap-text-button"
                onClick={onContinue}
              >
                Skip for now
              </button>
            </p>
          ) : uploading ? (
            <p className="ap-muted mt-5">
              Your file is still uploading. You can carry on while it does.
            </p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
