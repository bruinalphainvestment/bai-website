/** What the portal's route handlers share. Who is asking is in `access.ts`. */

/** No answer about a person may stay in a cache. */
export const NO_STORE = { 'Cache-Control': 'private, no-store' };

export function json(body: object, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function jsonError(status: number, error: string): Response {
  return json({ error }, status);
}

/**
 * True when a write came from the portal's own pages. The session cookie is
 * SameSite=Lax, which still lets other subdomains of the club's site send it.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin || !host || !URL.canParse(origin)) return false;
  return new URL(origin).host === host.toLowerCase();
}
