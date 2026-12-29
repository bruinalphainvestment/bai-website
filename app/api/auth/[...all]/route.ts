import { getAuth } from '@/lib/portal/auth';

/** better-auth's endpoints. The middleware serves them on the portal host only. */
async function handler(request: Request): Promise<Response> {
  const auth = await getAuth();
  return auth.handler(request);
}

export { handler as GET, handler as POST };
