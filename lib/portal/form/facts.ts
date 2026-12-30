import type { Answers, FormSection } from '../types';

export type Fact = { key: string; label: string; value: string };

/**
 * The answers officers look for first, such as year and major, in the order of
 * the form. Files and empty answers are left out.
 */
export function factsOf(sections: FormSection[], answers: Answers): Fact[] {
  return sections
    .flatMap(({ questions }) => questions)
    .flatMap(({ key, label, type, showInList }) => {
      const answer = answers[key];
      if (!showInList || type === 'file' || !answer) return [];
      const value =
        answer === true
          ? 'Yes'
          : Array.isArray(answer)
            ? answer.join(', ')
            : answer;
      return value ? [{ key, label, value }] : [];
    });
}
