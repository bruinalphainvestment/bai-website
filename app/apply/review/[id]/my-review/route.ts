import { checkOfficer, isSameOrigin, jsonError } from '@/lib/portal/access';
import { saveReview, type ReviewInput } from '@/lib/portal/data/review';

const STATUS = { invalid: 400, missing: 404, conflict: 409 } as const;

/**
 * Autosave for the signed-in officer's own review: a ReviewInput without its
 * `applicationId`, plus `account`, who the page is for. Answers `{ review }`,
 * or `{ error }` as `account`, `invalid`, `missing` or `conflict`; a conflict
 * comes with the stored `review`.
 * A route and not a server action, because a plain request can outlive the page
 * that sends it, so closing the tab doesn't lose the last words typed.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!isSameOrigin(request)) return jsonError(403, 'Not allowed.');
  const { viewer, response } = await checkOfficer(request);
  if (response) return response;

  const { id } = await params;
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== 'object' || body === null) {
    return jsonError(400, 'invalid');
  }
  // saveReview checks every other field.
  const { account, ...input } = body as { account: unknown } & Omit<
    ReviewInput,
    'applicationId'
  >;
  // Another tab may have signed someone else in since this page loaded, and
  // one officer's notes must not be saved as another's.
  if (account !== viewer.userId) return jsonError(409, 'account');

  const result = await saveReview(viewer, { ...input, applicationId: id });
  const headers = { 'Cache-Control': 'private, no-store' };
  if (result.ok) return Response.json({ review: result.review }, { headers });
  return Response.json(
    result.reason === 'conflict'
      ? { error: result.reason, review: result.review }
      : { error: result.reason },
    { status: STATUS[result.reason], headers },
  );
}
