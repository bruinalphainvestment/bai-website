import type { FileInfo } from '@/lib/portal/data/shared';
import { parseWebUrl } from '@/lib/portal/form/web-url';
import { formatDayAndTime } from '@/lib/portal/format';
import type { Answers, Question } from '@/lib/portal/types';

import type { Reading } from '../_lib/reading';
import { FileLink } from './file-link';

/** How to reach the applicant, and what they sent along. */
export function ContactLine({
  reading: { facts, isInBar, contacts },
  email,
  submittedAt,
  answers,
  files,
  resumeKey,
}: {
  reading: Reading;
  email: string;
  submittedAt: string;
  answers: Answers;
  files: Record<string, FileInfo>;
  /** The file that the pane shows, under its own name, while it is open. */
  resumeKey: string | null;
}) {
  return (
    <div className="rv-contact rv-small">
      {/* A wide screen has these in the bar when they fit there. */}
      {facts ? (
        <p
          className={`font-semibold wrap-anywhere ${isInBar ? 'lg:hidden' : ''}`}
        >
          {facts}
        </p>
      ) : null}
      <ul>
        <li>
          <a href={`mailto:${email}`} className="rv-plain">
            {email}
          </a>
        </li>
        {contacts.map(({ question, label }) => (
          <li
            key={question.key}
            data-in-pane={question.key === resumeKey || undefined}
          >
            {label ? (
              <span className="ap-muted">
                {label}
                {/[?:]$/.test(label) ? ' ' : ': '}
              </span>
            ) : null}
            <Contact
              question={question}
              value={String(answers[question.key])}
              files={files}
            />
          </li>
        ))}
        <li className="ap-muted">Submitted {formatDayAndTime(submittedAt)}</li>
      </ul>
    </div>
  );
}

function Contact({
  question: { type },
  value,
  files,
}: {
  question: Question;
  value: string;
  files: Record<string, FileInfo>;
}) {
  if (type === 'phone') {
    return (
      <a href={`tel:${value.replace(/[^\d+]/g, '')}`} className="rv-plain">
        {value}
      </a>
    );
  }
  const file = files[value];
  if (type === 'file' && file) return <FileLink file={file} />;

  // Checked again here: only http and https may become a link.
  const url = parseWebUrl(value);
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="rv-plain"
    >
      {url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : (
    value
  );
}
