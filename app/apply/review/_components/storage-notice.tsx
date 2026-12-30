import type { StorageNotice as Notice } from '@/lib/portal/data/usage';

const count = (value: number) => value.toLocaleString('en-US');
const megabytes = (bytes: number) =>
  `${count(Math.round(bytes / 1_000_000))} MB`;

/** What is running out, and who is stopped when it does. */
function describe({ kind, used, limit }: Notice): string {
  switch (kind) {
    case 'uploads':
      return `Applicants have uploaded ${count(used)} files in the last 31 days. At ${count(limit)}, nobody can upload a resume.`;
    case 'storedBytes':
      return `Uploaded files take up ${megabytes(used)}. At ${megabytes(limit)}, nobody can upload a resume.`;
    case 'downloads':
      return `Files have been opened ${count(used)} times in the last 31 days, so applicants can’t open theirs for now. At ${count(limit)}, officers can’t open any for 30 days.`;
    case 'downloadedBytes':
      return `Opening files has used ${megabytes(used)} in the last 31 days, so applicants can’t open theirs for now. At ${megabytes(limit)}, officers can’t open any for 30 days.`;
  }
}

/** For every officer, because each one can slow this down. */
export function StorageNotice({ notice }: { notice: Notice }) {
  const isReading =
    notice.kind === 'downloads' || notice.kind === 'downloadedBytes';
  return (
    <div className="rv-notice mb-5">
      <p>
        <strong>File storage is running low.</strong> {describe(notice)}{' '}
        {isReading ? 'Open only the resumes you need, and tell' : 'Tell'}{' '}
        whoever runs the site. The steps are in the handoff guide, under
        “Uploads Are Refused”.
      </p>
    </div>
  );
}
