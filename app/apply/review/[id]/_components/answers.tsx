import type { FileInfo } from '@/lib/portal/data/shared';
import { isEmpty } from '@/lib/portal/form/answers';
import { countWords } from '@/lib/portal/form/validate';
import { count } from '@/lib/portal/format';
import type { Answers, AnswerValue, Question } from '@/lib/portal/types';

import type { Reading } from '../_lib/reading';
import { FileLink } from './file-link';

/** What the contact line doesn't have, with the questions as they were submitted. */
export function AnswerList({
  reading: { sections, unanswered },
  answers,
  files,
}: {
  reading: Reading;
  answers: Answers;
  files: Record<string, FileInfo>;
}) {
  return (
    <div className="rv-answers">
      {sections.map(({ key, title, blocks }) => (
        <section key={key} aria-labelledby={`section-${key}`}>
          <h2 id={`section-${key}`} className="ap-display rv-heading">
            {title}
          </h2>
          {blocks.map((block) =>
            block.type === 'long' ? (
              <LongAnswer
                key={block.question.key}
                label={block.question.label}
                text={String(answers[block.question.key])}
              />
            ) : (
              <dl key={block.questions[0]?.key} className="rv-short">
                {block.questions.map((question) => (
                  <div key={question.key}>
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
            ),
          )}
        </section>
      ))}
      {unanswered.length > 0 ? (
        <div className="rv-unanswered rv-small ap-muted">
          <p>Not answered:</p>
          <ul>
            {unanswered.map(({ key, label }) => (
              <li key={key}>{label}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function LongAnswer({ label, text }: { label: string; text: string }) {
  return (
    <div className="rv-long">
      <h3>{label}</h3>
      <p className="rv-prose">{text}</p>
      <p className="rv-small ap-muted">{count(countWords(text), 'word')}</p>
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
  if (value === true) return 'Yes';
  if (value === undefined || value === false || isEmpty(value)) {
    return <span className="ap-muted">Not checked</span>;
  }

  if (Array.isArray(value)) {
    const items = value.map((choice) => <li key={choice}>{choice}</li>);
    // Without its bullets or numbers, Safari no longer takes it for a list.
    return question.type === 'ranking' ? (
      <ol role="list" className="rv-ranking">
        {items}
      </ol>
    ) : (
      <ul role="list">{items}</ul>
    );
  }

  switch (question.type) {
    case 'scale':
      return <Scale value={value} scale={question.scale} />;
    case 'email':
      return (
        <a href={`mailto:${encodeURIComponent(value)}`} className="rv-plain">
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
