import { sameAnswer } from '../../_components/answers';
import type { Answers } from '@/lib/portal/types';

export type Merge = {
  /** Both sides' changes; for a clash, this side's answer. */
  answers: Answers;
  /** Questions both sides changed, to different answers. */
  clashes: string[];
};

/**
 * Puts together two sets of edits that started from the same saved draft, so
 * that only a question changed on both sides needs a person to decide.
 */
export function mergeAnswers(
  base: Answers,
  mine: Answers,
  theirs: Answers,
): Merge {
  const answers: Answers = { ...theirs };
  const clashes: string[] = [];
  for (const key of new Set([...Object.keys(mine), ...Object.keys(base)])) {
    if (sameAnswer(mine[key], base[key])) continue;
    if (sameAnswer(mine[key], theirs[key])) continue;
    if (!sameAnswer(theirs[key], base[key])) clashes.push(key);
    const value = mine[key];
    if (value === undefined) delete answers[key];
    else answers[key] = value;
  }
  return { answers, clashes };
}
