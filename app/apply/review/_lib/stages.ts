import { DEFAULT_STAGES } from '@/lib/portal/form/defaults';
import {
  STAGES,
  type Cycle,
  type ReviewRound,
  type Stage,
} from '@/lib/portal/types';

/** The club's own names for the stages, or the usual ones when the cycle is gone. */
export function stageLabels(cycle: Cycle | null): Record<Stage, string> {
  const copy = cycle?.stages ?? DEFAULT_STAGES;
  return Object.fromEntries(
    STAGES.map((stage) => [stage, copy[stage].label]),
  ) as Record<Stage, string>;
}

/** The round someone is most likely reviewing for an applicant in this stage. */
export function roundOfStage(stage: Stage): ReviewRound {
  switch (stage) {
    case 'applied':
      return 'application';
    case 'coffeeChat':
      return 'coffeeChat';
    default:
      return 'finalRound';
  }
}
