/**
 * How the portal writes dates, counts and sizes. Every date is in the club's own
 * time zone, wherever the server or the reader is, so the server's HTML and the
 * browser agree.
 */
const TIME_ZONE = 'America/Los_Angeles';

function formatter(
  options: Intl.DateTimeFormatOptions,
): (iso: string) => string {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    ...options,
  });
  // Newer ICU data puts a narrow space before AM, and browsers and Node may
  // differ, which breaks hydration.
  return (iso) => format.format(new Date(iso)).replaceAll('\u202f', ' ');
}

// ─── For applicants: in full, with the time zone ─────────────────────────────

const monthAndDay = formatter({ month: 'long', day: 'numeric' });

/** "Monday, January 11" */
export const pacificDay = formatter({
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

/** "11:59 PM Pacific time" */
export function pacificTime(iso: string): string {
  return `${formatTime(iso)} Pacific time`;
}

/** "January 11 at 11:59 PM Pacific time" */
export function pacificMoment(iso: string): string {
  return `${monthAndDay(iso)} at ${pacificTime(iso)}`;
}

// ─── For officers: short, because they read many ─────────────────────────────

/** "Jan 11" */
export const formatDay = formatter({ month: 'short', day: 'numeric' });

/** "11:59 PM" */
export const formatTime = formatter({ hour: 'numeric', minute: '2-digit' });

/**
 * "Jan 11, 11:59 PM". Put together here, because Safari writes "Jan 11 at 11:59 PM"
 * for the two in one format.
 */
export function formatDayAndTime(iso: string): string {
  return `${formatDay(iso)}, ${formatTime(iso)}`;
}

// ─── For spreadsheets ────────────────────────────────────────────────────────

/** Swedish writes dates the way spreadsheets read and sort them. */
const sortable = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TIME_ZONE,
  dateStyle: 'short',
  timeStyle: 'medium',
});

/** "2027-01-11 23:59:00" */
export function toPacific(date: Date): string {
  return sortable.format(date);
}

// ─── Numbers ─────────────────────────────────────────────────────────────────

/** "1 question", "3 questions" */
export function count(
  amount: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return `${amount} ${amount === 1 ? singular : plural}`;
}

export function people(amount: number): string {
  return count(amount, 'person', 'people');
}

export function formatAverage(average: number): string {
  return average.toFixed(1);
}

/** For applicants: "82 KB", "1.4 MB", and "1.0 MB" from 1000 KB on. */
export function fileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  return kilobytes < 1000
    ? `${kilobytes} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** For officers: the same, but "1000 KB" stays until it is a whole MB. */
export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
