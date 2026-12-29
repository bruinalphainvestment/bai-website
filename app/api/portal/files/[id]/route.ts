import { checkViewer, jsonError } from '@/lib/portal/access';
import { getReadableFile } from '@/lib/portal/data/files';
import { contentDisposition } from '@/lib/portal/files/inspect';
import { getStore } from '@/lib/portal/files/store';
import { UPLOAD_TYPES } from '@/lib/portal/types';

/** One uploaded file, for its owner or an officer reading a submission. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { viewer, response } = await checkViewer(request);
  if (response) return response;

  const { id } = await params;
  const file = await getReadableFile(viewer, id);
  const stream = file && (await getStore().get(file.pathname));
  if (!stream) return jsonError(404, 'Not found.');

  const isPdf = file.contentType === UPLOAD_TYPES.pdf;
  return new Response(stream, {
    headers: {
      'Content-Type': file.contentType,
      'Content-Length': String(file.size),
      'Content-Disposition': contentDisposition(file.filename, isPdf),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // Chrome won't open a PDF whose response is sandboxed. A PDF is safe
      // without it: its bytes were checked and it can only be read as a PDF.
      'Content-Security-Policy': isPdf
        ? "frame-ancestors 'self'"
        : "default-src 'none'; sandbox",
    },
  });
}
