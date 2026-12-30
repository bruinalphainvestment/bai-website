/** What counts as an answer, and when two of them are the same. */
import type { Answers, AnswerValue } from '../types';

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

/** An empty answer is the same as no answer. */
export function sameAnswers(a: Answers, b: Answers): boolean {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    sameAnswer(a[key], b[key]),
  );
}
