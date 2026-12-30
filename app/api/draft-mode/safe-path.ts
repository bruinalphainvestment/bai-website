/** The path when it stays on this site, or `/`. Browsers read `/\` as `//`. */
export function safePath(path: string, origin: string): string {
  if (!path.startsWith('/') || !URL.canParse(path, origin)) return '/';
  const url = new URL(path, origin);
  return url.origin === new URL(origin).origin
    ? `${url.pathname}${url.search}${url.hash}`
    : '/';
}
