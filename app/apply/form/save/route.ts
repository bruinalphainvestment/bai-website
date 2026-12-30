import { saveDraft } from '@/lib/portal/data/applications';

import { handleWrite } from '../_lib/handle';

/** Saves the draft. Answers with a `SaveResponse`. */
export function POST(request: Request): Promise<Response> {
  return handleWrite(request, saveDraft);
}
