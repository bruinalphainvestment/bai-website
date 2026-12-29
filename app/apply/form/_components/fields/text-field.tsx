'use client';

import type { HTMLInputAutoCompleteAttribute, HTMLAttributes } from 'react';

import { countWords } from '@/lib/portal/form/validate';
import type { Question } from '@/lib/portal/types';

import { count } from '../../../_components/format';
import {
  describedBy,
  fieldId,
  SingleField,
  type FieldProps,
} from './shell';

type InputHints = {
  type: 'text' | 'email' | 'tel';
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: HTMLInputAutoCompleteAttribute;
};

/** The right phone keyboard and autofill. The checks are ours, not the browser's. */
function hintsFor(question: Question): InputHints {
  switch (question.type) {
    case 'email':
      return { type: 'email', autoComplete: 'email' };
    case 'phone':
      return { type: 'tel', autoComplete: 'tel' };
    case 'url':
      return { type: 'text', inputMode: 'url', autoComplete: 'url' };
    case 'number':
      return { type: 'text', inputMode: 'decimal', autoComplete: 'off' };
    default:
      return {
        type: 'text',
        autoComplete: /^(your )?(full name|name|first and last name)\b/i.test(
          question.label,
        )
          ? 'name'
          : 'off',
      };
  }
}

export function TextField(props: FieldProps<string>) {
  const { question, value = '', onChange, onBlur, error } = props;
  const { key, minWords, maxWords } = question;
  const hasLimits = minWords !== null || maxWords !== null;
  const counterId = `${fieldId(key)}-count`;

  const shared = {
    id: fieldId(key),
    className: 'ap-input',
    value,
    placeholder: question.placeholder ?? undefined,
    required: question.required,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy(props, ...(hasLimits ? [counterId] : [])),
    onBlur,
  };

  return (
    <SingleField {...props}>
      {question.type === 'longText' ? (
        <textarea
          {...shared}
          rows={7}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          {...shared}
          {...hintsFor(question)}
          autoCapitalize={
            question.type === 'url' || question.type === 'email'
              ? 'none'
              : undefined
          }
          spellCheck={question.type === 'shortText' ? undefined : false}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter in one answer shouldn't move on from the whole section.
            if (event.key === 'Enter') event.preventDefault();
          }}
        />
      )}
      {hasLimits ? (
        <WordCount
          id={counterId}
          words={countWords(value)}
          min={minWords}
          max={maxWords}
        />
      ) : null}
    </SingleField>
  );
}

function limitText(min: number | null, max: number | null): string {
  if (min !== null && max !== null) return `${min} to ${count(max, 'word')}`;
  if (max !== null) return `Up to ${count(max, 'word')}`;
  return `At least ${count(min ?? 0, 'word')}`;
}

function WordCount({
  id,
  words,
  min,
  max,
}: {
  id: string;
  words: number;
  min: number | null;
  max: number | null;
}) {
  const scale = max ?? min ?? 1;
  const isOver = max !== null && words > max;
  const isShort = min !== null && words < min;

  let note = limitText(min, max);
  if (isOver) note = `${count(words - max, 'word')} over the limit`;
  else if (words > 0 && isShort) note = `${count(min - words, 'word')} to go`;

  // Read out only when it changes from too short to enough to too long.
  let spoken = '';
  if (isOver) spoken = 'Over the word limit';
  else if (words > 0 && !isShort) spoken = 'Within the word limit';

  return (
    <div className="mt-3">
      <div aria-hidden="true" className="ap-meter" data-over={isOver}>
        <div
          className="ap-meter-fill"
          style={{ transform: `scaleX(${Math.min(1, words / scale)})` }}
        />
        {min !== null && max !== null && min > 1 ? (
          <span
            className="ap-meter-notch"
            style={{ left: `${(min / max) * 100}%` }}
          />
        ) : null}
      </div>
      <p
        id={id}
        className="mt-2 flex justify-between gap-4 text-[0.9375rem] tabular-nums"
      >
        <span className={isOver ? 'ap-error-text font-semibold' : 'ap-muted'}>
          {note}
        </span>
        <span className="ap-muted whitespace-nowrap">
          {max === null ? count(words, 'word') : `${words} of ${max}`}
        </span>
      </p>
      <p role="status" className="sr-only">
        {spoken}
      </p>
    </div>
  );
}
