import type { FileInfo } from '@/lib/portal/data/shared';
import { isEmpty } from '@/lib/portal/form/answers';
import { parseWebUrl } from '@/lib/portal/form/web-url';
import { fileSize } from '@/lib/portal/format';
import type {
  Answers,
  AnswerValue,
  FieldErrors,
  Question,
} from '@/lib/portal/types';

type Files = Record<string, FileInfo>;

/** One section's questions and answers, to read and not to edit. */
export function AnswerList({
  questions,
  answers,
  files,
  problems = {},
  onFix,
}: {
  questions: Question[];
  answers: Answers;
  files: Files;
  problems?: FieldErrors;
  /** Makes a question with a problem lead back to its field. */
  onFix?: (key: string) => void;
}) {
  return (
    <dl className="ap-answers">
      {questions.map((question) => {
        const { key, label } = question;
        const problem = problems[key];
        return (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              {/* An empty answer with a problem is said once, by the problem. */}
              {problem && isEmpty(answers[key]) ? null : (
                <AnswerText
                  question={question}
                  value={answers[key]}
                  files={files}
                />
              )}
              {problem ? (
                <span className="mt-1 flex flex-wrap items-center gap-x-5">
                  <span className="ap-field-error">{problem}</span>
                  {onFix ? (
                    <button
                      type="button"
                      className="ap-text-button"
                      onClick={() => onFix(key)}
                    >
                      Go to question
                      <span className="sr-only">: {label}</span>
                    </button>
                  ) : null}
                </span>
              ) : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function AnswerText({
  question,
  value,
  files,
}: {
  question: Question;
  value: AnswerValue | undefined;
  files: Files;
}) {
  if (question.type === 'confirm') return value === true ? 'Yes' : 'Not checked';
  if (value === undefined || isEmpty(value)) {
    return <span className="ap-muted">No answer</span>;
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  if (Array.isArray(value)) {
    const items = value.map((item) => <li key={item}>{item}</li>);
    return question.type === 'ranking' ? (
      <ol className="list-decimal pl-6">{items}</ol>
    ) : (
      <ul>{items}</ul>
    );
  }

  switch (question.type) {
    case 'file': {
      const file = files[value];
      if (!file) return <span className="ap-muted">File not found</span>;
      return (
        <>
          <a
            href={`/api/portal/files/${file.id}`}
            target="_blank"
            rel="noopener"
            className="ap-quiet-link font-semibold"
          >
            {file.filename}
          </a>{' '}
          <span className="ap-muted text-[0.9375rem]">
            {fileSize(file.size)}
          </span>
        </>
      );
    }
    case 'url': {
      const url = parseWebUrl(value);
      return url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="ap-quiet-link font-semibold"
        >
          {value}
        </a>
      ) : (
        value
      );
    }
    case 'scale':
      return question.scale ? `${value} out of ${question.scale.max}` : value;
    default:
      return <span className="ap-prose block">{value}</span>;
  }
}
