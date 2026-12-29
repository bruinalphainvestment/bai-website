import type { FileInfo } from '@/lib/portal/data/shared';
import { parseWebUrl } from '@/lib/portal/form/web-url';
import type {
  Answers,
  AnswerValue,
  FormSection,
  Question,
} from '@/lib/portal/types';

import { FileLink } from './file-link';

/** A submission, read back with the questions as they were when it was sent. */
export function AnswerList({
  form,
  answers,
  files,
}: {
  form: FormSection[];
  answers: Answers;
  files: Record<string, FileInfo>;
}) {
  return (
    <div className="rv-answers space-y-8">
      {form.map((section) => (
        <section key={section.key} aria-labelledby={`section-${section.key}`}>
          <h3
            id={`section-${section.key}`}
            className="ap-display rv-heading mb-2.5"
          >
            {section.title}
          </h3>
          <dl>
            {section.questions.map((question) => (
              <div
                key={question.key}
                className="rv-answer"
                data-short={question.type !== 'longText'}
              >
                <dt>{question.label}</dt>
                <dd>
                  <Answer
                    question={question}
                    value={answers[question.key]}
                    files={files}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

function Answer({
  question,
  value,
  files,
}: {
  question: Question;
  value: AnswerValue | undefined;
  files: Record<string, FileInfo>;
}) {
  if (value === undefined || value === '' || value === false) {
    return (
      <span className="ap-muted">
        {question.type === 'confirm' ? 'Not checked' : 'No answer'}
      </span>
    );
  }
  if (value === true) return 'Yes';

  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="ap-muted">No answer</span>;
    return question.type === 'ranking' ? (
      <ol className="list-decimal pl-5">
        {value.map((choice) => (
          <li key={choice}>{choice}</li>
        ))}
      </ol>
    ) : (
      <ul>
        {value.map((choice) => (
          <li key={choice}>{choice}</li>
        ))}
      </ul>
    );
  }

  switch (question.type) {
    case 'scale':
      return <Scale value={value} scale={question.scale} />;
    case 'url': {
      // Checked again here: only http and https may become a link.
      const url = parseWebUrl(value);
      return url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="ap-link"
        >
          {url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        value
      );
    }
    case 'email':
      return (
        <a href={`mailto:${encodeURIComponent(value)}`} className="ap-link">
          {value}
        </a>
      );
    case 'phone':
      return (
        <a href={`tel:${value.replace(/[^\d+]/g, '')}`} className="ap-link">
          {value}
        </a>
      );
    case 'file': {
      const file = files[value];
      return file ? <FileLink file={file} /> : 'This file is missing.';
    }
    default:
      return <span className="whitespace-pre-line">{value}</span>;
  }
}

function Scale({ value, scale }: { value: string; scale: Question['scale'] }) {
  if (!scale) return value;
  const { min, max, minLabel, maxLabel } = scale;
  const ends = [
    minLabel && `${min} is ${minLabel}`,
    maxLabel && `${max} is ${maxLabel}`,
  ].filter(Boolean);
  return (
    <>
      {value} of {max}
      {ends.length > 0 ? (
        <span className="ap-muted rv-small"> ({ends.join(', ')})</span>
      ) : null}
    </>
  );
}
