/**
 * Dates in the club's time zone, wherever the server or the reader is, so the
 * server's HTML and the browser agree.
 */
const TIME_ZONE = 'America/Los_Angeles';

const day = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  month: 'short',
  day: 'numeric',
});
const dayAndTime = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const time = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
});

/** Newer ICU data puts a narrow space before AM; browsers and Node may differ. */
function plainSpaces(text: string): string {
  return text.replace(/\u202f/g, ' ');
}

export function formatDay(iso: string): string {
  return plainSpaces(day.format(new Date(iso)));
}

export function formatDayAndTime(iso: string): string {
  return plainSpaces(dayAndTime.format(new Date(iso)));
}

export function formatTime(iso: string): string {
  return plainSpaces(time.format(new Date(iso)));
}

export function formatAverage(average: number): string {
  return average.toFixed(1);
}

export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function people(count: number): string {
  return count === 1 ? '1 person' : `${count} people`;
}
