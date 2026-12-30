import { handleLatest } from '../_lib/handle';

/**
 * The application as the server has it now. Answers with a `LatestResponse`. A
 * POST, so that it has an Origin to check and is never cached.
 */
export function POST(request: Request): Promise<Response> {
  return handleLatest(request);
}
