'use client';

import { OTHER_PREFIX } from '@/lib/portal/form/question-types';
import type { Question } from '@/lib/portal/types';

import {
  ClearAnswer,
  describedBy,
  FieldError,
  fieldId,
  GroupField,
  Help,
  SingleField,
  type FieldProps,
} from './shell';

/** The select's value for "Other". No real option can be blank. */
const OTHER_OPTION = ' ';

function isOther(question: Question, choice: string): boolean {
  return (
    question.allowOther &&
    !question.options.includes(choice) &&
    choice.startsWith(OTHER_PREFIX.trimEnd())
  );
}

/** What they typed after choosing "Other". */
export function otherText(choice: string): string {
  return choice.slice(OTHER_PREFIX.length);
}

/** "Other" is chosen and says nothing, so that box is what needs attention. */
function isBlankOther(choice: string | undefined): boolean {
  return choice !== undefined && otherText(choice).trim() === '';
}

function OtherInput({
  id,
  question,
  value,
  onChange,
  onBlur,
  error,
}: {
  id?: string;
  question: Question;
  value: string;
  onChange: (choice: string) => void;
  onBlur: () => void;
  error: string | null;
}) {
  return (
    <input
      id={id}
      type="text"
      className="ap-input mt-3"
      aria-label={`Other, for “${question.label}”`}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy({ question, error })}
      placeholder="Tell us more"
      value={otherText(value)}
      onChange={(event) => onChange(OTHER_PREFIX + event.target.value)}
      onBlur={onBlur}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.preventDefault();
      }}
    />
  );
}

/** Short options sit side by side; anything longer gets its own row. */
function isCompact(question: Question): boolean {
  const { options, allowOther } = question;
  return !allowOther && options.every((option) => option.length <= 16);
}

function gridClass(question: Question): string {
  return isCompact(question)
    ? 'grid gap-2.5 min-[26rem]:grid-cols-2'
    : 'grid gap-2.5';
}

export function SingleChoiceField(props: FieldProps<string>) {
  const { question, value = '', onChange, onBlur, error } = props;
  const choseOther = isOther(question, value);
  /** Where focus goes when they are sent here. */
  const id = fieldId(question.key);
  const focusOther = choseOther && isBlankOther(value);
  return (
    <GroupField {...props} role="radiogroup">
      <div className={gridClass(question)} data-invalid={Boolean(error)}>
        {question.options.map((option, index) => (
          <label key={option} className="ap-choice">
            <input
              id={index === 0 && !focusOther ? id : undefined}
              type="radio"
              name={question.key}
              checked={value === option}
              onChange={() => onChange(option)}
              onBlur={onBlur}
            />
            <span className="min-w-0">{option}</span>
          </label>
        ))}
        {question.allowOther ? (
          <label className="ap-choice">
            <input
              type="radio"
              name={question.key}
              checked={choseOther}
              onChange={() => onChange(OTHER_PREFIX)}
              onBlur={onBlur}
            />
            <span>Other</span>
          </label>
        ) : null}
      </div>
      {choseOther ? (
        <OtherInput {...props} id={focusOther ? id : undefined} value={value} />
      ) : null}
      <ClearAnswer {...props} />
    </GroupField>
  );
}

export function MultiChoiceField(props: FieldProps<string[]>) {
  const { question, value = [], onChange, onBlur, error } = props;
  const { options, maxChoices } = question;
  const other = value.find((choice) => isOther(question, choice));
  const isFull = maxChoices !== null && value.length >= maxChoices;
  const countId = `${fieldId(question.key)}-count`;
  /** Where focus goes when they are sent here. A disabled box can't take it. */
  const id = fieldId(question.key);
  const focusOther = isBlankOther(other);
  const focusOption = focusOther
    ? undefined
    : options.find((option) => !isFull || value.includes(option));

  /** Kept in the form's order, however they were ticked. */
  function put(choices: string[]) {
    onChange([
      ...options.filter((option) => choices.includes(option)),
      ...choices.filter((choice) => isOther(question, choice)),
    ]);
  }
  function toggle(choice: string, checked: boolean) {
    put(
      checked
        ? [...value, choice]
        : value.filter((existing) => existing !== choice),
    );
  }

  return (
    <GroupField
      {...props}
      describedByMore={maxChoices === null ? [] : [countId]}
    >
      <div className={gridClass(question)} data-invalid={Boolean(error)}>
        {options.map((option) => {
          const checked = value.includes(option);
          return (
            <label key={option} className="ap-choice">
              <input
                id={option === focusOption ? id : undefined}
                type="checkbox"
                checked={checked}
                disabled={isFull && !checked}
                onChange={(event) => toggle(option, event.target.checked)}
                onBlur={onBlur}
              />
              <span className="min-w-0">{option}</span>
            </label>
          );
        })}
        {question.allowOther ? (
          <label className="ap-choice">
            <input
              type="checkbox"
              checked={other !== undefined}
              disabled={isFull && other === undefined}
              onChange={(event) =>
                toggle(other ?? OTHER_PREFIX, event.target.checked)
              }
              onBlur={onBlur}
            />
            <span>Other</span>
          </label>
        ) : null}
      </div>
      {other === undefined ? null : (
        <OtherInput
          {...props}
          // With only "Other" ticked and no room, no option can take focus.
          id={focusOption === undefined ? id : undefined}
          value={other}
          onChange={(choice) =>
            put([...value.filter((existing) => existing !== other), choice])
          }
        />
      )}
      {maxChoices === null ? null : (
        <p id={countId} role="status" className="ap-muted mt-3 text-[0.9375rem]">
          {isFull
            ? `That’s all ${maxChoices}. Clear one to choose another.`
            : `Choose up to ${maxChoices}. ${value.length} chosen.`}
        </p>
      )}
    </GroupField>
  );
}

export function DropdownField(props: FieldProps<string>) {
  const { question, value = '', onChange, onBlur, error } = props;
  const choseOther = isOther(question, value);
  return (
    <SingleField {...props}>
      <select
        id={fieldId(question.key)}
        className="ap-input ap-select"
        value={choseOther ? OTHER_OPTION : value}
        required={question.required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(props)}
        onChange={(event) => {
          const { value: choice } = event.target;
          onChange(choice === OTHER_OPTION ? OTHER_PREFIX : choice);
        }}
        onBlur={onBlur}
      >
        <option value="">Choose one</option>
        {question.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
        {question.allowOther ? (
          <option value={OTHER_OPTION}>Other</option>
        ) : null}
      </select>
      {choseOther ? <OtherInput {...props} value={value} /> : null}
    </SingleField>
  );
}

export function ConfirmField(props: FieldProps<boolean>) {
  const { question, value = false, onChange, onBlur, error } = props;
  return (
    <div>
      <label className="ap-choice" data-invalid={Boolean(error)}>
        <input
          id={fieldId(question.key)}
          type="checkbox"
          checked={value}
          required={question.required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(props)}
          onChange={(event) => onChange(event.target.checked)}
          onBlur={onBlur}
        />
        <span className="min-w-0 font-semibold">
          {question.label}
          {question.required ? null : (
            <span className="ap-optional"> (optional)</span>
          )}
        </span>
      </label>
      <Help question={question} />
      <FieldError {...props} />
    </div>
  );
}
