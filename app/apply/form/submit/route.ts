import { submit } from '@/lib/portal/data/applications';

import { handleWrite } from '../_lib/handle';

/** In seconds. A submission also sends email. */
export const maxDuration = 60;

/** Submits, or submits again. Answers with a `SubmitResponse`. */
export function POST(request: Request): Promise<Response> {
  return handleWrite(request, submit);
}
