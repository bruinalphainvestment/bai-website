'use client';

import { useEffect, useRef, useState } from 'react';

import type { FileInfo } from '@/lib/portal/data/shared';
import type { Question } from '@/lib/portal/types';

import { AnswerText } from '../../_components/answer-list';
import { count } from '../../_components/format';
import type { Clash } from '../_lib/draft-store';

type Side = 'mine' | 'theirs';

const SIDES: { side: Side; label: string }[] = [
  { side: 'mine', label: 'On this page' },
  { side: 'theirs', label: 'Saved from the other tab or device' },
];

/**
 * The same question was answered differently in two places. Both answers are
 * shown whole, and nothing is saved until one is chosen.
 */
export function ClashDialog({
  clashes,
  questions,
  files,
  onResolve,
}: {
  clashes: Clash[];
  questions: Question[];
  files: Record<string, FileInfo>;
  onResolve: (keep: Record<string, Side>) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  /** Theirs where chosen, and this page's answer everywhere else. */
  const [keep, setKeep] = useState<Record<string, Side>>({});

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="ap-dialog"
      aria-labelledby="clash-heading"
      // Leaving without a choice would leave saving stuck. A browser lets a
      // page refuse once, so a second Escape or Back closes it all the same.
      onCancel={(event) => event.preventDefault()}
      onClose={() => {
        if (ref.current && !ref.current.open) ref.current.showModal();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onResolve(keep);
        }}
      >
        <h2 id="clash-heading" className="ap-display ap-subtitle">
          You changed {count(clashes.length, 'answer')} in two places
        </h2>
        <p className="ap-muted mt-3">
          Your application is also open somewhere else, and it was saved there.
          Choose which {clashes.length === 1 ? 'answer' : 'answers'} to keep.
        </p>

        <div className="mt-8 grid gap-10">
          {clashes.map((clash) => {
            const question = questions.find(({ key }) => key === clash.key);
            if (!question) return null;
            return (
              <fieldset key={clash.key} className="min-w-0">
                <legend className="ap-label">{question.label}</legend>
                <div className="mt-3 grid gap-2.5">
                  {SIDES.map(({ side, label }) => (
                    <label key={side} className="ap-choice">
                      <input
                        type="radio"
                        name={`clash-${clash.key}`}
                        checked={(keep[clash.key] ?? 'mine') === side}
                        onChange={() =>
                          setKeep((sides) => ({ ...sides, [clash.key]: side }))
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{label}</span>
                        <span className="mt-1 block max-h-60 overflow-y-auto break-words">
                          <AnswerText
                            question={question}
                            value={clash[side]}
                            files={files}
                          />
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}
        </div>

        <button type="submit" className="ap-button mt-8 max-[26rem]:w-full">
          Keep {clashes.length === 1 ? 'this answer' : 'these answers'}
        </button>
      </form>
    </dialog>
  );
}
