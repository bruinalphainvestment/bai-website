/** Every date on the portal is in the club's own time zone, and says so. */
const TIME_ZONE = 'America/Los_Angeles';

function format(iso: string, options: Intl.DateTimeFormatOptions): string {
  return (
    new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, ...options })
      .format(new Date(iso))
      // Browsers and Node disagree on this space, which breaks hydration.
      .replaceAll('\u202f', ' ')
  );
}

/** "Monday, January 11" */
export function pacificDay(iso: string): string {
  return format(iso, { weekday: 'long', month: 'long', day: 'numeric' });
}

/** "11:59 PM Pacific time" */
export function pacificTime(iso: string): string {
  return `${format(iso, { hour: 'numeric', minute: '2-digit' })} Pacific time`;
}

/** "January 11 at 11:59 PM Pacific time" */
export function pacificMoment(iso: string): string {
  return `${format(iso, { month: 'long', day: 'numeric' })} at ${pacificTime(iso)}`;
}

/** "1 question", "3 questions" */
export function count(amount: number, singular: string): string {
  return `${amount} ${singular}${amount === 1 ? '' : 's'}`;
}

/** "82 KB", "1.4 MB" */
export function fileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  return kilobytes < 1000
    ? `${kilobytes} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
