/** Which round belongs to which stage, and what rounds are called. */
import { STAGES, type ReviewRound, type Stage } from './types';

export const ROUND_LABELS: Record<ReviewRound, string> = {
  application: 'Application',
  coffeeChat: 'Coffee chat',
  finalRound: 'Interview',
};

/** The club chooses these. `stageLabels` in `form/defaults.ts` gives them for a cycle. */
export type StageLabels = Record<Stage, string>;

/** The round an applicant is being reviewed for. Null once there is a decision. */
export function roundFor(stage: Stage): ReviewRound | null {
  switch (stage) {
    case 'applied':
      return 'application';
    case 'coffeeChat':
      return 'coffeeChat';
    case 'finalRound':
      return 'finalRound';
    default:
      return null;
  }
}

/** The stages before a decision, in order. */
export const UNDECIDED_STAGES: Stage[] = STAGES.filter(
  (stage) => roundFor(stage) !== null,
);
