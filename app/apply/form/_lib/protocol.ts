import type {
  MyApplication,
  SaveResult,
  SubmitResult,
} from '@/lib/portal/data/applications';
import type { Answers, Cycle } from '@/lib/portal/types';

/** What the page may know about the cycle. */
export type FormCycle = Pick<
  Cycle,
  'id' | 'title' | 'closesAt' | 'intro' | 'sections' | 'confirmation'
>;

export type SaveRequest = {
  /** Who the page was rendered for, so a switched account never gets another person's answers. */
  account: string;
  version: number;
  answers: Answers;
};

type Refused = { ok: false; reason: 'signedOut' | 'account' };

/** `formId` differs from the page's own when the questions have changed since it loaded. */
export type SaveResponse = (SaveResult | Refused) & { formId?: string };
export type SubmitResponse = (SubmitResult | Refused) & { formId?: string };

export type { MyApplication };
