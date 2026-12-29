import 'server-only';

import { cache } from 'react';

import { getSessionCookie } from 'better-auth/cookies';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

import { getAuth } from './auth';
import { getDb } from './db';
import { portalOfficer } from './db/schema';
import { bootstrapAdmins } from './env';
import type { OfficerRole, Viewer } from './types';

/** A viewer who has been checked to be an officer, or an admin. */
export type OfficerViewer = Viewer & { officer: OfficerRole };
export type AdminViewer = Viewer & { officer: 'admin' };

export function isOfficer(viewer: Viewer): viewer is OfficerViewer {
  return viewer.officer !== null;
}

export function isAdmin(viewer: Viewer): viewer is AdminViewer {
  return viewer.officer === 'admin';
}

/** Read from the database every time, so removing an officer works at once. */
async function officerRole(email: string): Promise<OfficerRole | null> {
  if (bootstrapAdmins().includes(email)) return 'admin';
  const db = await getDb();
  const [row] = await db
    .select({ role: portalOfficer.role })
    .from(portalOfficer)
    .where(eq(portalOfficer.email, email));
  return row?.role ?? null;
}

/** Who sent this request, or null when nobody is signed in with a verified email. */
export async function viewerFromHeaders(
  requestHeaders: Headers,
): Promise<Viewer | null> {
  // Most landing page visitors have no cookie; spare them the database.
  if (!getSessionCookie(requestHeaders)) return null;
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session || !session.user.emailVerified) return null;

  const email = session.user.email.toLowerCase();
  return {
    userId: session.user.id,
    email,
    name: session.user.name || email,
    image: session.user.image ?? null,
    officer: await officerRole(email),
  };
}

// ─── Pages and server actions ────────────────────────────────────────────────

/** Null when signed out. Runs once per request however often it is called. */
export const getViewer = cache(
  async (): Promise<Viewer | null> => viewerFromHeaders(await headers()),
);

/** Sends a signed-out visitor to the landing page. */
export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect('/');
  return viewer;
}

/** For an applicant, officer pages look like they don't exist. */
export async function requireOfficer(): Promise<OfficerViewer> {
  const viewer = await requireViewer();
  if (!isOfficer(viewer)) notFound();
  return viewer;
}

export async function requireAdmin(): Promise<AdminViewer> {
  const viewer = await requireViewer();
  if (!isAdmin(viewer)) notFound();
  return viewer;
}

// ─── Route handlers ──────────────────────────────────────────────────────────

/** A JSON error that no cache may keep. */
export function jsonError(status: number, error: string): Response {
  return Response.json(
    { error },
    { status, headers: { 'Cache-Control': 'private, no-store' } },
  );
}

type Checked<T> =
  | { viewer: T; response?: undefined }
  | { viewer?: undefined; response: Response };

/** Like requireViewer, but gives back a 401 instead of redirecting. */
export async function checkViewer(request: Request): Promise<Checked<Viewer>> {
  const viewer = await viewerFromHeaders(request.headers);
  return viewer
    ? { viewer }
    : { response: jsonError(401, 'Sign in to continue.') };
}

export async function checkOfficer(
  request: Request,
): Promise<Checked<OfficerViewer>> {
  const { viewer, response } = await checkViewer(request);
  if (response) return { response };
  return isOfficer(viewer)
    ? { viewer }
    : { response: jsonError(404, 'Not found.') };
}

export async function checkAdmin(
  request: Request,
): Promise<Checked<AdminViewer>> {
  const { viewer, response } = await checkViewer(request);
  if (response) return { response };
  return isAdmin(viewer)
    ? { viewer }
    : { response: jsonError(404, 'Not found.') };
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
