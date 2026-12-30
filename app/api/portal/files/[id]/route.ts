import { loadContactEmail } from '@/app/apply/_components/contact-email';
import { checkViewer, jsonError } from '@/lib/portal/access';
import { getReadableFile } from '@/lib/portal/data/files';
import { reserveDownload } from '@/lib/portal/data/usage';
import { escapeHtml } from '@/lib/portal/email/template';
import { contentDisposition } from '@/lib/portal/files/inspect';
import { getStore } from '@/lib/portal/files/store';
import { UPLOAD_TYPES } from '@/lib/portal/types';

/** A page, because these links open in a tab of their own. */
async function tooMany(reason: 'quota' | 'full'): Promise<Response> {
  const why =
    reason === 'quota'
      ? 'You’ve opened files too many times today. Try again tomorrow.'
      : 'Files can’t be opened here right now. Yours is safe, and the officers can still read it.';
  const email = escapeHtml(await loadContactEmail());
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Try again later</title></head><body style="margin:0;background:#fff;color:#031E42;font:1.125rem/1.6 Helvetica,Arial,sans-serif"><main style="max-width:36rem;margin:0 auto;padding:4rem 1.5rem"><h1 style="font-size:1.75rem;line-height:1.2">This file can’t be opened right now</h1><p>${why}</p><p>If you need it sooner, email ${email}.</p></main></body></html>`,
    {
      status: 429,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

/** One uploaded file, for its owner or an officer reading a submission. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { viewer, response } = await checkViewer(request);
  if (response) return response;

  const { id } = await params;
  const file = await getReadableFile(viewer, id);
  if (!file) return jsonError(404, 'Not found.');

  // An id never gets other bytes. An owner's browser may keep its own copy, but
  // must ask before each use, and the check above has to pass again.
  const caching = {
    ETag: `"${file.id}"`,
    'Cache-Control': file.isOwn ? 'private, no-cache' : 'private, no-store',
  };
  const known = request.headers.get('if-none-match');
  if (known?.includes(caching.ETag)) {
    return new Response(null, { status: 304, headers: caching });
  }

  const refusal = await reserveDownload(viewer, file.size);
  if (refusal) return tooMany(refusal);
  const stream = await getStore().get(file.pathname);
  if (!stream) return jsonError(404, 'Not found.');

  const isPdf = file.contentType === UPLOAD_TYPES.pdf;
  return new Response(stream, {
    headers: {
      ...caching,
      'Content-Type': file.contentType,
      'Content-Length': String(file.size),
      'Content-Disposition': contentDisposition(file.filename, isPdf),
      'X-Content-Type-Options': 'nosniff',
      // Chrome won't open a PDF whose response is sandboxed. A PDF is safe
      // without it: its bytes were checked and it can only be read as a PDF.
      'Content-Security-Policy': isPdf
        ? "frame-ancestors 'self'"
        : "default-src 'none'; sandbox",
    },
  });
}
