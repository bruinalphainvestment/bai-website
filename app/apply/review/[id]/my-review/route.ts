import { checkOfficer, isSameOrigin, jsonError } from '@/lib/portal/access';
import { saveReview, type ReviewInput } from '@/lib/portal/data/review';

/**
 * Autosave for the signed-in officer's own review:
 * `{ account, round, score, notes }`, where `account` is who the page is for.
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
    return jsonError(400, 'Not a review.');
  }
  // saveReview checks every other field.
  const { account, round, score, notes } = body as { account: unknown } & Omit<
    ReviewInput,
    'applicationId'
  >;
  // Another tab may have signed someone else in since this page loaded, and
  // one officer's notes must not be saved as another's.
  if (account !== viewer.userId) return jsonError(409, 'Another account.');
  const isSaved = await saveReview(viewer, {
    applicationId: id,
    round,
    score,
    notes,
  });
  if (!isSaved) return jsonError(400, 'Not a review.');
  return Response.json(
    { savedAt: new Date().toISOString() },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
