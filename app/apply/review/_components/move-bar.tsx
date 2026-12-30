'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';

import type { MoveResult } from '@/lib/portal/data/review';
import { count } from '@/lib/portal/format';
import { STAGES, type Stage } from '@/lib/portal/types';

import { moveApplicantsAction } from '../actions';
import type { ListItem } from '../_lib/list';
import type { Selection } from './use-selection';

const SKIPPED: Record<MoveResult['skipped'][number]['reason'], string> = {
  changed: 'moved by another officer',
  missing: 'no longer available',
};

/** What the dialog shows is what is sent, whatever the list does behind it. */
type Move = { to: Stage; moving: ListItem[]; already: number };
type Outcome = { move: Move; result: MoveResult };

/** At the bottom of the screen: what to do with the selected applicants. */
export function MoveBar({
  selection: { selected, dropped, select, clear, dismissDropped },
  shown,
  stageLabels,
  userId,
  onClose,
}: {
  selection: Selection;
  /** The applicants on screen, who may not be the selected ones. */
  shown: ListItem[];
  stageLabels: Record<Stage, string>;
  userId: string;
  /** The button that had the focus is about to go. */
  onClose: () => void;
}) {
  const [to, setTo] = useState<Stage | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outcome || error) messageRef.current?.focus();
  }, [outcome, error]);

  const isSelecting = selected.length > 0;
  const hidden = selected.filter((item) => !shown.includes(item)).length;
  const hasMessage = Boolean(outcome || error) || dropped.length > 0;
  const moving = selected.filter(({ stage }) => stage !== to);
  // What the last move did gives way to the next selection.
  if (isSelecting && outcome) setOutcome(null);

  const confirm = () => {
    if (!to) return;
    setError(null);
    setMove({ to, moving, already: selected.length - moving.length });
    dialogRef.current?.showModal();
  };

  const submit = () => {
    if (!move) return;
    // The list updates before the answer is here, and these are no surprise.
    clear();
    const restore = () => select(selected, true);
    startTransition(async () => {
      try {
        const result = await moveApplicantsAction({
          account: userId,
          applications: move.moving.map(({ id, stage }) => ({
            applicationId: id,
            stage,
          })),
          to: move.to,
        });
        dialogRef.current?.close();
        if (!result) {
          restore();
          setError(
            'No applicants were moved. Reload the page before trying again.',
          );
          return;
        }
        setTo(null);
        setOutcome({ move, result });
      } catch {
        dialogRef.current?.close();
        restore();
        setError(
          'The move could not be confirmed. Reload the page before trying again.',
        );
      }
    });
  };

  return (
    <>
      {isSelecting || hasMessage ? (
        <section aria-label="Selected applicants" className="rv-action-bar">
          {hasMessage ? (
            <div className="flex w-full items-start justify-between gap-6">
              <div ref={messageRef} tabIndex={-1} className="self-center">
                {error ? (
                  <p role="alert" className="ap-error-text">
                    {error}
                  </p>
                ) : null}
                {outcome ? (
                  <OutcomeText outcome={outcome} stageLabels={stageLabels} />
                ) : null}
                {dropped.length > 0 ? (
                  <p role="alert" className="wrap-anywhere">
                    No longer selected:{' '}
                    {dropped.map(({ name }) => name).join(', ')}. The list
                    changed after you selected{' '}
                    {dropped.length === 1 ? 'this applicant' : 'them'}.
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                className="rv-link"
                onClick={() => {
                  setOutcome(null);
                  setError(null);
                  dismissDropped();
                  onClose();
                }}
              >
                Dismiss
              </button>
            </div>
          ) : null}
          {isSelecting ? (
            <>
              <div className="flex items-center gap-4">
                <p role="status" className="font-semibold tabular-nums">
                  {selected.length} selected
                  {hidden > 0 ? `, ${hidden} not shown` : null}
                </p>
                <button
                  type="button"
                  className="rv-link"
                  onClick={() => {
                    clear();
                    onClose();
                  }}
                >
                  Clear selection
                </button>
              </div>
              <div className="flex items-center gap-2 max-sm:w-full">
                <label htmlFor="move-to" className="whitespace-nowrap">
                  Move to
                </label>
                <select
                  id="move-to"
                  className="rv-input rv-select min-w-0 sm:w-48"
                  value={to ?? ''}
                  onChange={(event) =>
                    setTo((event.target.value || null) as Stage | null)
                  }
                >
                  <option value="">Select a stage</option>
                  {STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {stageLabels[stage]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="rv-button rv-button-primary shrink-0"
                  disabled={!to || moving.length === 0}
                  onClick={confirm}
                >
                  Move
                </button>
              </div>
              {to && moving.length === 0 ? (
                <p role="alert" className="rv-small w-full">
                  {selected.length === 1
                    ? 'This applicant is'
                    : 'These applicants are'}{' '}
                  already in {stageLabels[to]}.
                </p>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}

      <dialog
        ref={dialogRef}
        className="rv-dialog"
        aria-labelledby="move-title"
        // Escape would hide a move that is already running.
        onCancel={(event) => isPending && event.preventDefault()}
      >
        <h2 id="move-title" className="ap-display rv-heading">
          {move
            ? `Move ${count(move.moving.length, 'applicant')} to ${stageLabels[move.to]}?`
            : null}
        </h2>
        {move ? (
          <>
            <ul className="mt-3 wrap-anywhere">
              {move.moving.map(({ id, name, stage }) => (
                <li key={id}>
                  {name}, {stageLabels[stage]}
                </li>
              ))}
            </ul>
            {move.already > 0 ? (
              <p className="mt-3">
                {count(move.already, 'selected applicant')}{' '}
                {move.already === 1 ? 'is' : 'are'} already in{' '}
                {stageLabels[move.to]}.
              </p>
            ) : null}
            <p className="mt-3">
              Applicants do not see the new stage until it is released.
            </p>
          </>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="rv-button"
            disabled={isPending}
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rv-button rv-button-primary"
            disabled={isPending}
            onClick={submit}
          >
            {isPending
              ? 'Moving'
              : `Move ${count(move?.moving.length ?? 0, 'applicant')}`}
          </button>
        </div>
      </dialog>
    </>
  );
}

function OutcomeText({
  outcome: {
    move: { to, moving },
    result: { moved, skipped },
  },
  stageLabels,
}: {
  outcome: Outcome;
  stageLabels: Record<Stage, string>;
}) {
  const names = new Map(moving.map(({ id, name }) => [id, name]));
  return (
    <>
      <p>
        {moved.length === 0
          ? 'No applicants were moved.'
          : `${count(moved.length, 'applicant')} moved to ${stageLabels[to]}.`}
      </p>
      {skipped.length > 0 ? (
        <p className="wrap-anywhere">
          Not moved:{' '}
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
              ({SKIPPED[reason]})
            </span>
          ))}
          .
        </p>
      ) : null}
    </>
  );
}
