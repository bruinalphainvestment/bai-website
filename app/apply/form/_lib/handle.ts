import 'server-only';

import { createHash } from 'node:crypto';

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
} from '@/lib/portal/data/applications';
import { cycleState } from '@/lib/portal/form/cycle-state';
import { loadCycle, loadPortal } from '@/lib/portal/form/load';
import type { Cycle, FormSection, Viewer } from '@/lib/portal/types';

import type { LatestResponse } from './protocol';

/** Far more than a whole form of the longest answers a person would write. */
const MAX_BODY_BYTES = 1024 * 1024;

const latestSchema = z.object({ account: z.string() });
const writeSchema = latestSchema.extend({
  application: z.string(),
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
  const mine = cycle && (await getMine(viewer, cycle.id));
  if (!mine) return reply({ ok: false, reason: 'missing' });
  const result = await answer(viewer, cycle, mine, body.data);
  return reply({ ...result, formId: formIdOf(cycle.sections) });
}

/** Saving and submitting. */
export function handleWrite<T extends object>(
  request: Request,
  write: (viewer: Viewer, cycle: Cycle, input: SaveInput) => Promise<T>,
): Promise<Response> {
  return handle(
    request,
    writeSchema,
    async (viewer, cycle, mine, { application, version, answers }) =>
      // The page is about an application from another cycle.
      application === mine.id
        ? write(viewer, cycle, { version, answers })
        : { ok: false, reason: 'missing' },
  );
}

/** What the server has, for a page that may be older than it looks. */
export function handleLatest(request: Request): Promise<Response> {
  return handle(
    request,
    latestSchema,
    async (_viewer, cycle, application): Promise<LatestResponse> => {
      const now = new Date();
      return {
        ok: true,
        application,
        isOpen: cycleState(cycle, now) === 'open',
        closesIn: cycle.closesAt
          ? Date.parse(cycle.closesAt) - now.getTime()
          : null,
      };
    },
  );
}
