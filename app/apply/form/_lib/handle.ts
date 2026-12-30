import 'server-only';

import { z } from 'zod';

import {
  isSameOrigin,
  jsonError,
  viewerFromHeaders,
} from '@/lib/portal/access';
import {
  getMine,
  type MyApplication,
  type SaveInput,
  type SaveResult,
  type SubmitResult,
} from '@/lib/portal/data/applications';
import { loadCycle, loadPortal } from '@/lib/portal/form/load';
import type { Cycle, Viewer } from '@/lib/portal/types';

import { answerWrite, cycleNow } from './answer-write';

/** Far more than a whole form of the longest answers a person would write. */
const MAX_BODY_BYTES = 1024 * 1024;

const latestSchema = z.object({ account: z.string() });
const writeSchema = latestSchema.extend({
  application: z.string(),
  formId: z.string(),
  version: z.number().int().nonnegative(),
  answers: z.record(z.string(), z.unknown()),
  after: z
    .object({
      answers: z.record(z.string(), z.unknown()),
      isRequired: z.boolean(),
    })
    .optional(),
});

/**
 * The current cycle, with dates and questions at most 15 seconds old. Which
 * cycle that is comes from the cached portal page. Every save asks, so the
 * reads are shared.
 */
export async function loadCurrentCycle(): Promise<Cycle | null> {
  const { cycle } = await loadPortal();
  return cycle && loadCycle(cycle.id, { fresh: 'shared' });
}

function reply(body: object, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

/**
 * What every request from the form has in common: who is asking, a sane body,
 * and the cycle, which never comes from the browser.
 *
 * These are route handlers and not server actions because an applicant can keep
 * the form open for days. An action's id changes with a deployment, which would
 * break that page, and a fetch can outlive the page it was sent from.
 */
async function handle<Body extends { account: string }>(
  request: Request,
  schema: z.ZodType<Body>,
  answer: (
    viewer: Viewer,
    cycle: Cycle,
    mine: MyApplication,
    body: Body,
  ) => Promise<object>,
): Promise<Response> {
  if (!isSameOrigin(request)) return jsonError(403, 'Not allowed.');
  const viewer = await viewerFromHeaders(request.headers);
  if (!viewer) return reply({ ok: false, reason: 'signedOut' }, 401);

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return jsonError(413, 'Too large.');
  }
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, 'Not understood.');
  if (body.data.account !== viewer.userId) {
    return reply({ ok: false, reason: 'account' }, 409);
  }

  const cycle = await loadCurrentCycle();
  if (!cycle) return reply({ ok: false, reason: 'missing' });
  // Before reading the application: "closed" must mean that it is final.
  const now = cycleNow(cycle);
  const mine = await getMine(viewer, cycle.id);
  if (!mine) return reply({ ok: false, reason: 'missing' });
  return reply({ ...now, ...(await answer(viewer, cycle, mine, body.data)) });
}

/** Saving and submitting. */
export function handleWrite(
  request: Request,
  write: (
    viewer: Viewer,
    cycle: Cycle,
    input: SaveInput,
  ) => Promise<SaveResult | SubmitResult>,
): Promise<Response> {
  return handle(request, writeSchema, (viewer, cycle, mine, body) =>
    answerWrite(
      cycle,
      mine,
      body,
      (input) => write(viewer, cycle, input),
      () => getMine(viewer, cycle.id),
    ),
  );
}

/** What the server has, for a page that may be older than it looks. */
export function handleLatest(request: Request): Promise<Response> {
  return handle(
    request,
    latestSchema,
    async (_viewer, _cycle, application) => ({ ok: true, application }),
  );
}
