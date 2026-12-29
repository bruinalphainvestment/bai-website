'use client';

import { useEffect, useRef, useState } from 'react';

import type { Answers, FieldErrors, FormSection } from '@/lib/portal/types';

import { isEmpty } from '../../_components/answers';
import { ChevronIcon } from '../../_components/icons';

/** A section by its place in the form, or what comes after them. */
export type Step = number | 'review' | 'done';

type StepLink = {
  step: Step;
  title: string;
  note: string | null;
  isDone: boolean;
};

export function stepLinks(
  sections: FormSection[],
  answers: Answers,
  problems: FieldErrors,
  submission: 'none' | 'current' | 'outdated',
): StepLink[] {
  const links: StepLink[] = sections.map((section, index) => {
    const { questions } = section;
    const left = questions.filter(({ key }) => problems[key]).length;
    // Nothing in it is needed, but nothing in it is done either.
    const isSkippable =
      left === 0 && questions.every(({ key }) => isEmpty(answers[key]));
    return {
      step: index,
      title: section.title,
      note: left > 0 ? `${left} left` : isSkippable ? 'Optional' : 'Complete',
      isDone: left === 0 && !isSkippable,
    };
  });
  return [
    ...links,
    {
      step: 'review',
      title: 'Review and submit',
      note: { none: null, current: 'Submitted', outdated: 'Not resubmitted' }[
        submission
      ],
      isDone: submission === 'current',
    },
  ];
}

function StepList({
  links,
  current,
  onGo,
}: {
  links: StepLink[];
  current: Step;
  onGo: (step: Step) => void;
}) {
  return (
    <ol>
      {links.map(({ step, title, note, isDone }) => (
        <li key={step}>
          <button
            type="button"
            className="ap-rail-item cursor-pointer"
            data-done={isDone}
            aria-current={step === current ? 'step' : undefined}
            onClick={() => onGo(step)}
          >
            <span aria-hidden="true" className="ap-rail-node" />
            <span className="ap-rail-title block">{title}</span>
            {note ? (
              <span className="ap-muted block text-[0.9375rem]">{note}</span>
            ) : null}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Desktop: the whole form at a glance, beside the questions. */
export function Rail({
  children,
  ...list
}: {
  links: StepLink[];
  current: Step;
  onGo: (step: Step) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="ap-rail">
      <nav aria-label="Application sections">
        <StepList {...list} />
      </nav>
      <div className="mt-6 border-t border-[var(--ap-hairline)] pt-5 text-[0.9375rem]">
        {children}
      </div>
    </div>
  );
}

/** Phones and tablets: where you are, and the same list when you tap it. */
export function StepBar({
  links,
  current,
  onGo,
  children,
}: {
  links: StepLink[];
  current: Step;
  onGo: (step: Step) => void;
  /** The save status. */
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const position = links.findIndex((link) => link.step === current);
  const isDone = current === 'done';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="ap-stepbar">
      <div className="ap-shell flex min-h-14 items-center justify-between gap-4">
        <button
          ref={buttonRef}
          type="button"
          className="-ml-1 flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 px-1 text-left"
          aria-expanded={open}
          aria-controls="ap-step-list"
          onClick={() => setOpen((value) => !value)}
        >
          <span className="font-semibold whitespace-nowrap">
            {isDone ? 'All sections' : `Step ${position + 1} of ${links.length}`}
          </span>
          <ChevronIcon
            className={`transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
        <span className="text-right text-[0.9375rem] leading-tight">
          {children}
        </span>
      </div>
      <div
        aria-hidden="true"
        className="ap-stepbar-track"
        style={{
          transform: `scaleX(${isDone ? 1 : (position + 1) / links.length})`,
        }}
      />
      <nav
        id="ap-step-list"
        aria-label="Application sections"
        hidden={!open}
        className="ap-steps-list ap-shell absolute inset-x-0 top-full max-h-[70dvh] overflow-y-auto border-b border-[var(--ap-hairline)] bg-cream py-4 shadow-[0_24px_40px_-24px_rgb(10_20_40/0.5)]"
      >
        <StepList
          links={links}
          current={current}
          onGo={(step) => {
            setOpen(false);
            onGo(step);
          }}
        />
      </nav>
    </div>
  );
}
