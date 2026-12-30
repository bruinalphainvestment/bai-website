/** How far along an application is. Every page asks here, so they always agree. */
import type { Answers, FormSection } from '../types';
import { isEmpty, sameAnswers } from './answers';
import { validateAnswers } from './validate';

/** The answers as submitting them would store them: trimmed, with links spelled out. */
export function asSubmitted(
  sections: FormSection[],
  answers: Answers,
): Answers {
  return validateAnswers(sections, answers, 'submit').answers;
}

/**
 * Whether what officers have is behind the draft, in a way that submitting
 * again would change.
 */
export function hasUnsubmittedChanges(
  sections: FormSection[],
  answers: Answers,
  submitted: Answers | null,
): boolean {
  return (
    submitted !== null &&
    !sameAnswers(
      asSubmitted(sections, answers),
      asSubmitted(sections, submitted),
    )
  );
}

export function progressOf(
  sections: FormSection[],
  answers: Answers,
): { questions: number; answered: number } {
  const questions = sections.flatMap((section) => section.questions);
  const problems = validateAnswers(sections, answers, 'submit').errors;
  return {
    questions: questions.length,
    answered: questions.filter(
      ({ key }) => !isEmpty(answers[key]) && !problems[key],
    ).length,
  };
}
