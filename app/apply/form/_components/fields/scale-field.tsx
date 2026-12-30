'use client';

import type { CSSProperties } from 'react';

import {
  ClearAnswer,
  describedBy,
  fieldId,
  GroupField,
  SingleField,
  type FieldProps,
} from './shell';

/** More steps than this don't fit as buttons on a phone. */
const MAX_BUTTONS = 11;

export function ScaleField(props: FieldProps<string>) {
  const { question, value = '', onChange, onBlur, error } = props;
  const { min, max, minLabel, maxLabel } = question.scale ?? {
    min: 1,
    max: 1,
    minLabel: null,
    maxLabel: null,
  };
  const steps = Array.from({ length: max - min + 1 }, (_, i) =>
    String(min + i),
  );

  if (steps.length > MAX_BUTTONS) {
    return (
      <SingleField {...props}>
        <select
          id={fieldId(question.key)}
          className="ap-input ap-select"
          value={value}
          required={question.required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(props)}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        >
          <option value="">
            Choose from {min} to {max}
          </option>
          {steps.map((step) => (
            <option key={step} value={step}>
              {step}
            </option>
          ))}
        </select>
      </SingleField>
    );
  }

  return (
    <GroupField {...props} role="radiogroup">
      <div
        className="ap-scale"
        data-invalid={Boolean(error)}
        style={
          {
            '--ap-scale-wide': steps.length,
            '--ap-scale-narrow':
              steps.length > 6 ? Math.ceil(steps.length / 2) : steps.length,
          } as CSSProperties
        }
      >
        {steps.map((step, index) => (
          <label key={step} className="ap-scale-step">
            <input
              id={index === 0 ? fieldId(question.key) : undefined}
              type="radio"
              name={question.key}
              checked={value === step}
              onChange={() => onChange(step)}
              onBlur={onBlur}
            />
            {step}
          </label>
        ))}
      </div>
      {minLabel || maxLabel ? (
        <p className="ap-muted mt-2 flex justify-between gap-6 text-[0.9375rem]">
          <span>{minLabel ? `${min}: ${minLabel}` : null}</span>
          <span className="text-right">
            {maxLabel ? `${max}: ${maxLabel}` : null}
          </span>
        </p>
      ) : null}
      <ClearAnswer {...props} />
    </GroupField>
  );
}
