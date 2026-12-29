/** Room for the multipart boundaries and the two short text fields. */
const FORM_OVERHEAD_BYTES = 16 * 1024;

/**
 * Reads form data without ever holding more than the limit. The declared length
 * is checked first, then the bytes are counted, since that header can be absent
 * or wrong. Null when the body isn't form data.
 */
export async function readLimitedForm(
  request: Request,
  maxFileBytes: number,
): Promise<FormData | 'too-large' | null> {
  const limit = maxFileBytes + FORM_OVERHEAD_BYTES;
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data\b/i.test(contentType) || !request.body) {
    return null;
  }
  if (Number(request.headers.get('content-length') ?? 0) > limit) {
    return 'too-large';
  }

  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > limit) {
      await reader.cancel().catch(() => undefined);
      return 'too-large';
    }
    chunks.push(value);
  }

  try {
    return await new Response(Buffer.concat(chunks), {
      headers: { 'Content-Type': contentType },
    }).formData();
  } catch {
    return null;
  }
}
