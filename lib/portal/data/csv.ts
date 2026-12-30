/**
 * One cell. Excel and Sheets run text that starts like a formula, so an
 * applicant could attack an officer's computer; an apostrophe keeps it text.
 */
export function csvCell(value: string | number | null): string {
  if (typeof value === 'number') return String(value);
  const text = value ?? '';
  const isFormula = /^\s*[=+\-@＝＋－＠]/.test(text) || /^[\t\r\n]/.test(text);
  return `"${(isFormula ? `'${text}` : text).replaceAll('"', '""')}"`;
}

/** Swedish writes dates the way spreadsheets read and sort them. */
const pacificStamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Los_Angeles',
  dateStyle: 'short',
  timeStyle: 'medium',
});

/** "2027-01-11 23:59:00", in the club's own time zone. */
export function toPacific(date: Date): string {
  return pacificStamp.format(date);
}

/** Starts with a byte order mark, without which Excel misreads accents. */
export function toCsv(rows: (string | number | null)[][]): string {
  return `\uFEFF${rows.map((row) => `${row.map(csvCell).join(',')}\r\n`).join('')}`;
}
