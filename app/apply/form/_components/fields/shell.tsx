import type { AnswerValue, Question } from '@/lib/portal/types';

/** What every kind of field gets. */
export type FieldProps<Value extends AnswerValue = AnswerValue> = {
  question: Question;
  value: Value | undefined;
  onChange: (value: AnswerValue) => void;
  onBlur: () => void;
  error: string | null;
  /** Read the error out when it appears, because focus won't move to it. */
  announceError: boolean;
};

/** The element that gets focus when someone is sent to this question. */
export function fieldId(key: string): string {
  return `q-${key}`;
}

/** Takes someone to a question. False when it isn't on the page. */
export function goToField(key: string): boolean {
  const field = document.getElementById(fieldId(key));
  if (!field) return false;
  field.focus({ preventScroll: true });
  field.closest('[data-question]')?.scrollIntoView({ block: 'start' });
  return true;
}

function helpId(key: string): string {
  return `q-${key}-help`;
}

function errorId(key: string): string {
  return `q-${key}-error`;
}

/** Ids for aria-describedby, or undefined when there is nothing to point at. */
export function describedBy(
  { question, error }: Pick<FieldProps, 'question' | 'error'>,
  ...more: string[]
): string | undefined {
  const ids = [
    question.help ? helpId(question.key) : null,
    ...more,
    error ? errorId(question.key) : null,
  ].filter((id) => id !== null);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export function LabelText({ question }: { question: Question }) {
  return (
    <>
      {question.label}
      {question.required ? null : (
        <span className="ap-optional"> (optional)</span>
      )}
    </>
  );
}

export function Help({ question }: { question: Question }) {
  if (!question.help) return null;
  return (
    <p id={helpId(question.key)} className="ap-muted ap-prose mt-1">
      {question.help}
    </p>
  );
}

export function FieldError({
  question,
  error,
  announceError,
}: Pick<FieldProps, 'question' | 'error' | 'announceError'>) {
  return (
    <div role={announceError ? 'alert' : undefined}>
      {error ? (
        <p id={errorId(question.key)} className="ap-field-error mt-2.5">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A radio button can't be unticked, so an optional question needs another way
 * back to no answer. Focus goes to the first choice, as this button is gone.
 */
export function ClearAnswer({
  question,
  value,
  onChange,
}: Pick<FieldProps, 'question' | 'value' | 'onChange'>) {
  if (question.required || !value) return null;
  return (
    <button
      type="button"
      className="ap-text-button mt-2"
      onClick={() => {
        onChange('');
        requestAnimationFrame(() =>
          document.getElementById(fieldId(question.key))?.focus(),
        );
      }}
    >
      Clear answer
      <span className="sr-only">, for “{question.label}”</span>
    </button>
  );
}

/** A question answered with one control. */
export function SingleField({
  children,
  ...props
}: Pick<FieldProps, 'question' | 'error' | 'announceError'> & {
  children: React.ReactNode;
}) {
  const { question } = props;
  return (
    <div>
      <label htmlFor={fieldId(question.key)} className="ap-label">
        <LabelText question={question} />
      </label>
      <Help question={question} />
      <div className="mt-3">{children}</div>
      <FieldError {...props} />
    </div>
  );
}

/** A question answered with several controls. */
export function GroupField({
  children,
  role,
  describedByMore = [],
  ...props
}: Pick<FieldProps, 'question' | 'error' | 'announceError'> & {
  children: React.ReactNode;
  role?: 'radiogroup';
  describedByMore?: string[];
}) {
  const { question, error } = props;
  return (
    <fieldset
      role={role}
      aria-required={role && question.required ? true : undefined}
      aria-invalid={role && error ? true : undefined}
      aria-describedby={describedBy(props, ...describedByMore)}
      className="min-w-0"
    >
      <legend className="ap-label">
        <LabelText question={question} />
      </legend>
      <Help question={question} />
      <div className="mt-3">{children}</div>
      <FieldError {...props} />
    </fieldset>
  );
}
