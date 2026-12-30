import type { MyApplication } from '@/lib/portal/data/applications';
import type { Answers, Cycle, FieldErrors } from '@/lib/portal/types';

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
  /** The questions this page has. With other questions it could erase answers. */
  formId: string;
  /** The version these answers are based on. */
  version: number;
  answers: Answers;
  /**
   * For a page that is closing and can't wait: what it sent just before, with
   * no answer yet. If that is what the server has now, one version on, these
   * answers follow it. A version alone could be somebody else's.
   */
  after?: {
    answers: Answers;
    /** It is a submission on its way, which these answers must not get ahead of. */
    isRequired: boolean;
  };
};

/** Nobody is signed in, or somebody else, so there is nothing more to say. */
type Stranger = { ok: false; reason: 'signedOut' | 'account' };
type Missing = { ok: false; reason: 'missing' };

/** What every other answer says about the cycle. */
type CycleNow = {
  /** Differs from the page's own when the questions have changed since it loaded. */
  formId: string;
  isOpen: boolean;
  /** Milliseconds until applications close, by the server's clock. */
  closesIn: number | null;
};

/** Nothing was written, and this is what the server has. */
type Refused = {
  ok: false;
  reason: 'conflict' | 'closed' | 'formChanged';
  application: MyApplication;
};

export type SaveReply =
  | {
      ok: true;
      version: number;
      /** Fields that were cut or dropped. */
      errors: FieldErrors;
      /** When there is more to know than that the version went up by one. */
      application?: MyApplication;
    }
  | Refused
  | Missing;

export type SubmitReply =
  | { ok: true; application: MyApplication }
  | { ok: false; reason: 'invalid'; errors: FieldErrors }
  | Refused
  | Missing;

export type LatestReply = { ok: true; application: MyApplication };

type Response<T> = (T & CycleNow) | Missing | Stranger;
export type SaveResponse = Response<SaveReply>;
export type SubmitResponse = Response<SubmitReply>;
export type LatestResponse = Response<LatestReply>;

export type { MyApplication };
