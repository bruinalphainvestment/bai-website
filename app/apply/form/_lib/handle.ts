import 'server-only';

import { createHash } from 'node:crypto';

import { z } from 'zod';

import {
  isSameOrigin,
  jsonError,
  viewerFromHeaders,
} from '@/lib/portal/access';
import { loadCycle, loadPortal } from '@/lib/portal/form/load';
import type { Cycle, FormSection, Viewer } from '@/lib/portal/types';

/** Far more than a whole form of the longest answers a person would write. */
const MAX_BODY_BYTES = 1024 * 1024;

const requestSchema = z.object({
  account: z.string(),
  version: z.number().int().nonnegative(),
  answers: z.record(z.string(), z.unknown()),
});

/** Changes when the questions do, so an open page can tell that it is out of date. */
export function formIdOf(sections: FormSection[]): string {
  return createHash('sha256')
    .update(JSON.stringify(sections))
    .digest('base64url')
    .slice(0, 16);
}

/**
 * The current cycle as it is right now. Which cycle that is comes from the
 * cached portal page; its dates and questions are read again.
 */
export async function loadCurrentCycle(): Promise<Cycle | null> {
  const { cycle } = await loadPortal();
  return cycle && loadCycle(cycle.id, { fresh: true });
}

function reply(body: object, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

/**
 * Everything saving and submitting have in common: who is asking, a sane body,
 * and the cycle, which never comes from the browser.
 *
 * These are route handlers and not server actions because an applicant can keep
 * the form open for days. An action's id changes with a deployment, which would
 * break that page, and a fetch can outlive the page it was sent from.
 */
export async function handleWrite<T extends object>(
  request: Request,
  write: (
    viewer: Viewer,
    cycle: Cycle,
    input: { version: number; answers: unknown },
  ) => Promise<T>,
): Promise<Response> {
  if (!isSameOrigin(request)) return jsonError(403, 'Not allowed.');
  const viewer = await viewerFromHeaders(request.headers);
  if (!viewer) return reply({ ok: false, reason: 'signedOut' }, 401);

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return jsonError(413, 'Too large.');
  }
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, 'Not understood.');
  const { account, ...input } = body.data;
  if (account !== viewer.userId) {
    return reply({ ok: false, reason: 'account' }, 409);
  }

  const cycle = await loadCurrentCycle();
  if (!cycle) return reply({ ok: false, reason: 'missing' });
  const result = await write(viewer, cycle, input);
  return reply({ ...result, formId: formIdOf(cycle.sections) });
}
