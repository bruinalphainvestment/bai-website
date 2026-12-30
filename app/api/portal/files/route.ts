import { loadContactEmail } from '@/app/apply/_components/contact-email';
import { loadCurrentCycle } from '@/app/apply/form/_lib/handle';
import { checkViewer, isSameOrigin, jsonError } from '@/lib/portal/access';
import { uploadFile, type UploadResult } from '@/lib/portal/data/files';
import { readLimitedForm } from '@/lib/portal/files/read-form';
import { MAX_UPLOAD_BYTES } from '@/lib/portal/types';

type Refusal = Exclude<
  Extract<UploadResult, { ok: false }>['reason'],
  // These name the club's address, which officers can change.
  'quota' | 'full'
>;

const TOO_LARGE = 'That file is over 4 MB. Upload a smaller one.';
const REFUSALS: Record<Refusal, [status: number, message: string]> = {
  closed: [403, 'Applications are not open right now.'],
  question: [400, 'This question does not take a file. Reload the page.'],
  size: [413, TOO_LARGE],
  type: [415, 'Upload a PDF or a Word (.docx) file.'],
};

/**
 * Upload one file. Form fields: `account`, `cycleId`, `questionKey`, `file`.
 * Answers with `{ file: FileInfo }`, whose id goes into the draft, or `{ error }`
 * to show. Status 409 with the error `account` means someone else has signed in
 * since the page loaded: the file must not land in their application.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return jsonError(403, 'Not allowed.');
  const { viewer, response } = await checkViewer(request);
  if (response) return response;

  const form = await readLimitedForm(request, MAX_UPLOAD_BYTES);
  if (form === 'too-large') return jsonError(413, TOO_LARGE);
  const file = form?.get('file');
  const account = form?.get('account');
  const cycleId = form?.get('cycleId');
  const questionKey = form?.get('questionKey');
  if (
    !(file instanceof File) ||
    typeof cycleId !== 'string' ||
    typeof questionKey !== 'string'
  ) {
    return jsonError(400, 'Choose a file to upload.');
  }
  if (account !== viewer.userId) return jsonError(409, 'account');
  if (file.size > MAX_UPLOAD_BYTES) return jsonError(413, TOO_LARGE);

  // The form only ever shows the current cycle. Looking up whatever id was sent
  // would let anyone signed in use up our reads from Sanity.
  const cycle = await loadCurrentCycle();
  if (cycle?.id !== cycleId) return jsonError(404, 'Not found.');

  const result = await uploadFile(viewer, cycle, {
    questionKey,
    filename: file.name,
    bytes: Buffer.from(await file.arrayBuffer()),
  });
  if (!result.ok) {
    const { reason } = result;
    if (reason !== 'quota' && reason !== 'full') {
      return jsonError(...REFUSALS[reason]);
    }
    const help = `Email us at ${await loadContactEmail()} and we’ll help.`;
    return reason === 'quota'
      ? jsonError(409, `You’ve reached the limit for uploads. ${help}`)
      : jsonError(503, `We can’t take uploads right now. ${help}`);
  }
  return Response.json(
    { file: result.file },
    { status: 201, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
