import { draftMode } from 'next/headers';
import { redirect } from 'next/navigation';

import { safePath } from '../safe-path';

export async function GET(request: Request): Promise<Response> {
  const draft = await draftMode();
  draft.disable();

  const url = new URL(request.url);
  redirect(safePath(url.searchParams.get('redirect') ?? '/', url.origin));
}
