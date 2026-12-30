'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';

import { isPageOf, requireAdmin, requireOfficer } from '@/lib/portal/access';
import { getApplication } from '@/lib/portal/data/applicants';
import {
  addOfficer,
  listOfficers,
  removeOfficer,
  type OfficerChange,
} from '@/lib/portal/data/officers';
import {
  releaseStages,
  resendUndelivered,
  retryEmail,
  type ReleaseResult,
} from '@/lib/portal/data/release';
import {
  setStage,
  setStages,
  type MoveResult,
  type SetStageResult,
} from '@/lib/portal/data/review';
import { ForbiddenError } from '@/lib/portal/data/shared';
import type { EmailStatus } from '@/lib/portal/db/schema';
import { loadCurrentCycle } from '@/lib/portal/form/current';
import { loadCycle } from '@/lib/portal/form/load';
import { STAGES } from '@/lib/portal/types';

/**
 * Anyone can call these with anything, so each checks who is asking and what
 * they sent. Someone without the role gets the same 404 a page gives. Each is
 * also told whose page asks, and changes nothing when that is someone else's.
 */

const pageSchema = z.object({
  /** Whose page asks. Someone else may have signed in since. */
  account: z.string(),
});

/** An application, with the stage the officer saw. */
const stageSchema = z.object({
  applicationId: z.guid(),
  stage: z.enum(STAGES),
});
const setStageSchema = pageSchema.extend({
  ...stageSchema.shape,
  to: z.enum(STAGES),
});

/** `refused`, with nothing changed: the input or the account is wrong. */
export async function setStageAction(
  input: z.input<typeof setStageSchema>,
): Promise<SetStageResult | { ok: false; reason: 'refused' }> {
  const viewer = await requireOfficer();
  const parsed = setStageSchema.safeParse(input);
  if (!parsed.success || !isPageOf(viewer, parsed.data.account)) {
    return { ok: false, reason: 'refused' };
  }
  const { applicationId, stage, to } = parsed.data;
  const result = await setStage(viewer, applicationId, to, stage);
  refresh();
  return result;
}

const applicationsSchema = pageSchema.extend({
  applications: z.array(stageSchema).min(1).max(2000),
});
const moveSchema = applicationsSchema.extend({ to: z.enum(STAGES) });

/** Null, with nothing moved, when the input or the account is wrong or no cycle is current. */
export async function moveApplicantsAction(
  input: z.input<typeof moveSchema>,
): Promise<MoveResult | null> {
  const viewer = await requireOfficer();
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success || !isPageOf(viewer, parsed.data.account)) return null;
  const cycle = await loadCurrentCycle();
  if (!cycle) return null;
  const { applications, to } = parsed.data;
  const result = await setStages(viewer, cycle.id, applications, to);
  refresh();
  return result;
}

// Each action that sends emails reads the cycle again (`fresh: true`): an email
// can't be taken back once it says the old words.

/** Null, with nothing released, when the input or the account is wrong. */
export async function releaseAction(
  input: z.input<typeof applicationsSchema>,
): Promise<ReleaseResult | 'noCycle' | null> {
  const viewer = await requireAdmin();
  const parsed = applicationsSchema.safeParse(input);
  if (!parsed.success || !isPageOf(viewer, parsed.data.account)) return null;
  const cycle = await loadCurrentCycle({ fresh: true });
  if (!cycle) return 'noCycle';
  const result = await releaseStages(viewer, cycle, parsed.data.applications);
  refresh();
  return result;
}

/**
 * Sends the emails that are known not to have gone out. Null, with nothing
 * sent, when the account is wrong.
 */
export async function resendAction(
  input: z.input<typeof pageSchema>,
): Promise<{ requeued: number } | 'noCycle' | null> {
  const viewer = await requireAdmin();
  const parsed = pageSchema.safeParse(input);
  if (!parsed.success || !isPageOf(viewer, parsed.data.account)) return null;
  const cycle = await loadCurrentCycle({ fresh: true });
  if (!cycle) return 'noCycle';
  const { requeued } = await resendUndelivered(viewer, cycle);
  refresh();
  return { requeued };
}

const retrySchema = pageSchema.extend({
  applicationId: z.guid(),
  emailId: z.guid(),
});

/**
 * `wait`: the mail service is busy. `nothingToDo`: sent already, or being sent.
 * `refused`: the input or the account is wrong.
 */
export type RetryResult =
  | 'sent'
  | 'skipped'
  | 'wait'
  | 'notSent'
  | 'nothingToDo'
  | 'refused';

function toRetryResult(status: EmailStatus | null): RetryResult {
  switch (status) {
    case null:
      return 'nothingToDo';
    case 'sent':
    case 'skipped':
      return status;
    case 'queued':
      return 'wait';
    default:
      return 'notSent';
  }
}

export async function retryEmailAction(
  input: z.input<typeof retrySchema>,
): Promise<RetryResult> {
  const viewer = await requireAdmin();
  const parsed = retrySchema.safeParse(input);
  if (!parsed.success || !isPageOf(viewer, parsed.data.account)) {
    return 'refused';
  }
  const { applicationId, emailId } = parsed.data;

  // An application from an earlier cycle gets that cycle's email.
  const application = await getApplication(viewer, applicationId);
  const cycle =
    application && (await loadCycle(application.cycleId, { fresh: true }));
  if (!cycle) return 'nothingToDo';

  const status = await retryEmail(viewer, cycle, emailId);
  refresh();
  return toRetryResult(status);
}

// ─── Officers ────────────────────────────────────────────────────────────────

export type OfficerActionResult =
  | OfficerChange
  /**
   * `exists`: use the list to change them. `forbidden`: no longer an admin.
   * `account`: the page was made for someone else.
   */
  | { ok: false; reason: 'exists' | 'forbidden' | 'account' };

/** The admin's own role can go between the check above and the change itself. */
async function orForbidden(
  change: () => Promise<OfficerActionResult>,
): Promise<OfficerActionResult> {
  try {
    const result = await change();
    refresh();
    return result;
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, reason: 'forbidden' };
    }
    throw error;
  }
}

const removeSchema = pageSchema.extend({
  email: z
    .string()
    .max(1000)
    .transform((email) => email.trim().toLowerCase()),
});
const roleSchema = removeSchema.extend({
  role: z.enum(['admin', 'reviewer']),
});
const officerSchema = roleSchema.extend({ name: z.string().max(1000) });

export async function addOfficerAction(
  input: z.input<typeof officerSchema>,
): Promise<OfficerActionResult> {
  const viewer = await requireAdmin();
  const parsed = officerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const { account, ...officer } = parsed.data;
  if (!isPageOf(viewer, account)) return { ok: false, reason: 'account' };

  return orForbidden(async () => {
    // Adding someone twice would quietly change their role and name.
    const officers = await listOfficers(viewer);
    return officers.some(({ email }) => email === officer.email)
      ? { ok: false, reason: 'exists' }
      : addOfficer(viewer, officer);
  });
}

export async function changeRoleAction(
  input: z.input<typeof roleSchema>,
): Promise<OfficerActionResult> {
  const viewer = await requireAdmin();
  const parsed = roleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const { account, email, role } = parsed.data;
  if (!isPageOf(viewer, account)) return { ok: false, reason: 'account' };

  return orForbidden(async () => {
    const officers = await listOfficers(viewer);
    const officer = officers.find((one) => one.email === email);
    // Without this, changing someone who was just removed would add them back.
    return officer
      ? addOfficer(viewer, { email, role, name: officer.name })
      : { ok: false, reason: 'missing' };
  });
}

export async function removeOfficerAction(
  input: z.input<typeof removeSchema>,
): Promise<OfficerActionResult> {
  const viewer = await requireAdmin();
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const { account, email } = parsed.data;
  if (!isPageOf(viewer, account)) return { ok: false, reason: 'account' };
  return orForbidden(() => removeOfficer(viewer, email));
}
