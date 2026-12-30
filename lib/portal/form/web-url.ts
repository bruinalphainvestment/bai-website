/**
 * The http(s) link someone meant, or null. Adds a missing `https://`, so
 * `linkedin.com/in/x` works. Refuses every other scheme (`javascript:`,
 * `data:`, `mailto:`), links that carry a login, and hosts that are not a
 * public domain name.
 */
export function parseWebUrl(input: string): string | null {
  const text = input.trim();
  // The URL parser drops tabs and newlines, which can hide a scheme.
  if (!text || /\s/.test(text)) return null;

  let candidate = text;
  if (!/^https?:\/\//i.test(text)) {
    // A colon followed by a digit is a port, not a scheme.
    if (/^[a-z][a-z\d+.-]*:(?!\d)/i.test(text)) return null;
    candidate = `https://${text}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!/^([a-z\d_-]+\.)+[a-z][a-z\d-]*[a-z\d]$/i.test(url.hostname))
    return null;
  return url.href;
}
