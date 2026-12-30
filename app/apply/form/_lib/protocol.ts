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

export type LatestRequest = {
  /** Who the page was rendered for, so a switched account never gets another person's answers. */
  account: string;
};

export type WriteRequest = LatestRequest & {
  /** The application's id, so a page from an earlier cycle can't write to the new one. */
  application: string;
  version: number;
  answers: Answers;
};

type Refused = { ok: false; reason: 'signedOut' | 'account' };

/** `formId` differs from the page's own when the questions have changed since it loaded. */
type WithFormId<T> = T & { formId?: string };

export type SaveResponse = WithFormId<SaveResult | Refused>;
export type SubmitResponse = WithFormId<SubmitResult | Refused>;
export type LatestResponse = WithFormId<
  | {
      ok: true;
      application: MyApplication;
      isOpen: boolean;
      /** Milliseconds until applications close, by the server's clock. */
      closesIn: number | null;
    }
  | { ok: false; reason: 'missing' }
  | Refused
>;

export type { MyApplication };
