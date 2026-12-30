import type { Answers, FormSection, QuestionType } from '../types';

export type Fact = { key: string; label: string; value: string };

const TYPES: QuestionType[] = [
  'shortText',
  'singleChoice',
  'dropdown',
  'multiChoice',
];

/**
 * The form as applicants are asked it. What officers see beside a name is not
 * part of a question, so compare forms by this.
 */
export function withoutMarks(sections: FormSection[]): FormSection[] {
  return sections.map((section) => ({
    ...section,
    questions: section.questions.map((question) => {
      const asked = { ...question };
      delete asked.showInList;
      return asked;
    }),
  }));
}

/** "Junior" says what it is about. "Yes", "4", "None" and "N/A" need their question. */
function speaksForItself(type: QuestionType, value: string): boolean {
  return (
    TYPES.includes(type) &&
    /\p{L}/u.test(value) &&
    !/^\W*(yes|no|none|n\/?a|not applicable|not sure|maybe)\b/i.test(value)
  );
}

/**
 * The answers officers look for first, such as year and major, in the order of
 * the form. They are shown without their question, so a marked answer that
 * means nothing by itself is left out.
 */
export function factsOf(sections: FormSection[], answers: Answers): Fact[] {
  return sections
    .flatMap(({ questions }) => questions)
    .flatMap(({ key, label, type, showInList }) => {
      const answer = answers[key];
      if (!showInList || !answer || answer === true) return [];
      const value = Array.isArray(answer) ? answer.join(', ') : answer;
      return speaksForItself(type, value) ? [{ key, label, value }] : [];
    });
}

/** "Junior, Economics". Empty when there are none. */
export function factsText(facts: Fact[]): string {
  return facts.map(({ value }) => value).join(', ');
}
