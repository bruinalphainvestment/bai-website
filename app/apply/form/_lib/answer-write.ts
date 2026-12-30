/**
 * What happens to a save or a submit once it is known who sent it. Apart from
 * `handle.ts` so that tests can run it against a made-up database.
 */
import { createHash } from 'node:crypto';

import type {
  MyApplication,
  SaveInput,
  SaveResult,
  SubmitResult,
} from '@/lib/portal/data/applications';
import { sameAnswers } from '@/lib/portal/form/answers';
import { cycleState } from '@/lib/portal/form/cycle-state';
import { validateAnswers } from '@/lib/portal/form/validate';
import type { Cycle, FormSection } from '@/lib/portal/types';

import type { SaveReply, SubmitReply } from './protocol';

/** A `WriteRequest` that has been checked, except for what is in its answers. */
export type WriteBody = {
  application: string;
  formId: string;
  version: number;
  answers: Record<string, unknown>;
  after?: { answers: Record<string, unknown>; isRequired: boolean };
};

/**
 * Changes when the questions do, so an open page can tell that it is out of date.
 * What officers see beside a name is not part of the question.
 */
export function formIdOf(sections: FormSection[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify(sections, (key, value: unknown) =>
        key === 'showInList' ? undefined : value,
      ),
    )
    .digest('base64url')
    .slice(0, 16);
}

/** How the cycle is right now, for every reply. */
export function cycleNow(cycle: Cycle) {
  const now = new Date();
  return {
    formId: formIdOf(cycle.sections),
    isOpen: cycleState(cycle, now) === 'open',
    closesIn: cycle.closesAt
      ? Date.parse(cycle.closesAt) - now.getTime()
      : null,
  };
}

/**
 * The version to write over: the page's own, or the next when that is what it
 * sent just before. Null when it must come after something that isn't there.
 */
function versionFor(
  cycle: Cycle,
  row: MyApplication,
  { version, after }: WriteBody,
): number | null {
  if (!after) return version;
  const isNext =
    row.version === version + 1 &&
    (['draft', 'submit'] as const).some((mode) =>
      sameAnswers(
        validateAnswers(cycle.sections, after.answers, mode).answers,
        row.answers,
      ),
    );
  if (isNext) return row.version;
  return after.isRequired ? null : version;
}

const conflict = (application: MyApplication) =>
  ({ ok: false, reason: 'conflict', application }) as const;

/**
 * Writes, unless this page is about another application or other questions. A
 * refusal always comes with what the server has, so that the page never has to
 * guess, such as whether an earlier submit arrived.
 */
export async function answerWrite<Result extends SaveResult | SubmitResult>(
  cycle: Cycle,
  mine: MyApplication,
  body: WriteBody,
  write: (input: SaveInput) => Promise<Result>,
  read: () => Promise<MyApplication | null>,
): Promise<SaveReply | SubmitReply> {
  if (body.application !== mine.id) return { ok: false, reason: 'missing' };
  if (body.formId !== formIdOf(cycle.sections)) {
    return { ok: false, reason: 'formChanged', application: mine };
  }

  const { answers } = body;
  const writeOver = (row: MyApplication) => {
    const version = versionFor(cycle, row, body);
    return version === null ? conflict(row) : write({ answers, version });
  };
  let result: SaveResult | SubmitResult = await writeOver(mine);
  if (body.after && !result.ok && result.reason === 'conflict') {
    // What it follows may have arrived in the meantime.
    result = await writeOver((await read()) ?? result.application);
  }

  if (result.ok) {
    if ('application' in result) return result;
    const { version, errors } = result;
    const application = await read();
    if (!application) return { ok: false, reason: 'missing' };
    // Mostly the page knows the rest. Not when it missed a version, or when
    // what it sent was already there, such as from a submit in another tab.
    const isKnown =
      mine.version === body.version &&
      application.version === version &&
      application.submittedAt === mine.submittedAt;
    return isKnown
      ? { ok: true, version, errors }
      : { ok: true, version, errors, application };
  }
  switch (result.reason) {
    case 'closed': {
      // Read after it was refused, when nothing more can arrive.
      const application = await read();
      return application
        ? { ok: false, reason: 'closed', application }
        : { ok: false, reason: 'missing' };
    }
    case 'missing':
      return { ok: false, reason: 'missing' };
    default:
      return result;
  }
}
