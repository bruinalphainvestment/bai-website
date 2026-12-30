import type { StorageNotice as Notice } from '@/lib/portal/data/usage';

const count = (value: number) => value.toLocaleString('en-US');
const megabytes = (bytes: number) =>
  `${count(Math.round(bytes / 1_000_000))} MB`;

/** What is running out, and who is stopped when it does. */
function describe({ kind, used, limit }: Notice): string {
  switch (kind) {
    case 'uploads':
      return `${count(used)} of ${count(limit)} file uploads used in the last 31 days. At the limit, applicants can’t upload resumes.`;
    case 'storedBytes':
      return `${megabytes(used)} of ${megabytes(limit)} of file storage used. At the limit, applicants can’t upload resumes.`;
    case 'downloads':
      return `Files were opened ${count(used)} of ${count(limit)} times allowed in 31 days. Applicants can’t open their files now. At the limit, officers can’t open any for 30 days.`;
    case 'downloadedBytes':
      return `${megabytes(used)} of ${megabytes(limit)} of file downloads used in the last 31 days. Applicants can’t open their files now. At the limit, officers can’t open any for 30 days.`;
  }
}

/** For every officer, because each one can slow this down. */
export function StorageNotice({ notice }: { notice: Notice }) {
  const isReading =
    notice.kind === 'downloads' || notice.kind === 'downloadedBytes';
  return (
    <p
      className="rv-notice rv-small mb-4"
      data-tone={isReading ? 'bad' : undefined}
    >
      {describe(notice)}{' '}
      {isReading ? 'Open only the resumes you need, and see' : 'See'} “Uploads
      Are Refused” in the handoff guide.
    </p>
  );
}
