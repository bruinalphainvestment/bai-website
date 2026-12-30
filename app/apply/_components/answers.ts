import { validateAnswers } from '@/lib/portal/form/validate';
import type {
  Answers,
  AnswerValue,
  FieldErrors,
  FormSection,
} from '@/lib/portal/types';

export function isEmpty(value: AnswerValue | undefined): boolean {
  if (value === undefined || value === false) return true;
  return value !== true && value.length === 0;
}

export function sameAnswer(
  a: AnswerValue | undefined,
  b: AnswerValue | undefined,
): boolean {
  if (isEmpty(a) && isEmpty(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index]);
  }
  return a === b;
}

/** An empty answer is the same as no answer, as it is on the server. */
export function sameAnswers(a: Answers, b: Answers): boolean {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    sameAnswer(a[key], b[key]),
  );
}

/** The answers as submitting them would store them: trimmed, with links spelled out. */
export function asSubmitted(sections: FormSection[], answers: Answers): Answers {
  return validateAnswers(sections, answers, 'submit').answers;
}

/**
 * Whether what officers have is behind the draft, in a way that submitting
 * again would change. Every page uses this one, so they always agree.
 */
export function hasUnsubmittedChanges(
  sections: FormSection[],
  answers: Answers,
  submitted: Answers | null,
): boolean {
  return (
    submitted !== null &&
    !sameAnswers(asSubmitted(sections, answers), asSubmitted(sections, submitted))
  );
}

export type Progress = {
  questions: number;
  answered: number;
  /** What stands between these answers and submitting. */
  problems: FieldErrors;
};

export function progressOf(sections: FormSection[], answers: Answers): Progress {
  const questions = sections.flatMap((section) => section.questions);
  const problems = validateAnswers(sections, answers, 'submit').errors;
  return {
    questions: questions.length,
    answered: questions.filter(
      ({ key }) => !isEmpty(answers[key]) && !problems[key],
    ).length,
    problems,
  };
}
