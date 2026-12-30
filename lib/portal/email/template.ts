import type { EmailCopy } from '../types';

export type RenderedEmail = { subject: string; html: string; text: string };

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Fills {{name}} and {{cycle}} in one pass, so a value can't smuggle in another placeholder. */
function fill(copy: string, values: { name: string; cycle: string }): string {
  return copy.replace(
    /\{\{\s*(name|cycle)\s*\}\}/g,
    (_, key: 'name' | 'cycle') => values[key],
  );
}

/**
 * Plain copy from Sanity into an email. Everything is escaped after filling, so
 * neither an applicant's name nor the copy can add markup.
 */
export function renderEmail(
  copy: EmailCopy,
  values: { name: string; cycle: string },
  statusUrl: string,
): RenderedEmail {
  const body = fill(copy.body, values).trim();
  const paragraphs = body
    .split(/\n\s*\n/)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px">${escapeHtml(paragraph.trim()).replaceAll('\n', '<br>')}</p>`,
    )
    .join('');
  const url = escapeHtml(statusUrl);

  return {
    subject: fill(copy.subject, values).replace(/\s+/g, ' ').trim(),
    text: `${body}\n\nApplication status: ${statusUrl}\n`,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#ffffff"><div style="max-width:560px;margin:0 auto;padding:32px 24px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.6;color:#031E42">${paragraphs}<p style="margin:24px 0 0"><a href="${url}" style="display:inline-block;padding:12px 20px;background:#031E42;color:#ffffff;text-decoration:none;border-radius:2px">View application status</a></p></div></body></html>`,
  };
}
