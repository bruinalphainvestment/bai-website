import Link from 'next/link';

const REASONS = {
  changed: 'moved by another officer',
  alreadyReleased: 'already released',
  missing: 'no longer available',
};

/** Who was left out of a move or a release, and why. Nothing when nobody was. */
export function SkippedApplicants({
  label,
  skipped,
  applicants,
}: {
  /** "Not moved" */
  label: string;
  skipped: { applicationId: string; reason: keyof typeof REASONS }[];
  /** Everyone it was for, as they were on screen. */
  applicants: { id: string; name: string }[];
}) {
  if (skipped.length === 0) return null;
  const names = new Map(applicants.map(({ id, name }) => [id, name]));
  return (
    <p className="wrap-anywhere">
      {label}:{' '}
      {skipped.map(({ applicationId, reason }, index) => (
        <span key={applicationId}>
          {index > 0 ? ', ' : null}
          <Link
            href={`/review/${applicationId}`}
            prefetch={false}
            className="ap-link"
          >
            {names.get(applicationId)}
          </Link>{' '}
          ({REASONS[reason]})
        </span>
      ))}
      .
    </p>
  );
}
