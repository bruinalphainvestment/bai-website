'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';

import type { ReleaseResult } from '@/lib/portal/data/review';
import type { Stage, StageCopy } from '@/lib/portal/types';

import { releaseAction } from '../../actions';
import { people } from '../../_lib/format';

type Person = {
  id: string;
  name: string;
  email: string;
  /** What they see now. */
  sees: string | null;
};
type Group = { stage: Stage; copy: StageCopy; people: Person[] };
/** The names and stages come from what was on screen when it was released. */
type Outcome = { result: ReleaseResult; groups: Group[] };

/** Pick, read who gets what, confirm. Nothing is picked for you: it can't be undone. */
export function ReleaseForm({
  groups,
  isEmailSetUp,
}: {
  groups: Group[];
  isEmailSetUp: boolean;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outcome) outcomeRef.current?.focus();
  }, [outcome]);

  // Someone may have been moved or released since they were picked.
  const chosen = groups
    .map((group) => ({
      ...group,
      people: group.people.filter(({ id }) => picked.has(id)),
    }))
    .filter((group) => group.people.length > 0);
  const total = chosen.reduce((sum, group) => sum + group.people.length, 0);

  const pick = (ids: string[], isPicked: boolean) => {
    const next = new Set(picked);
    for (const id of ids) {
      if (isPicked) next.add(id);
      else next.delete(id);
    }
    setPicked(next);
  };

  const release = () => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await releaseAction(
          chosen.flatMap(({ stage, people: ready }) =>
            ready.map(({ id }) => ({ applicationId: id, stage })),
          ),
        );
        dialogRef.current?.close();
        if (!result) {
          setError('Nothing was released: no application cycle is current.');
          return;
        }
        setOutcome({ result, groups: chosen });
        setPicked(new Set());
      } catch {
        dialogRef.current?.close();
        setError(
          'We could not confirm the release. Reload this page to see who is still waiting before you try again.',
        );
      }
    });
  };

  return (
    <>
      {outcome ? (
        <div ref={outcomeRef} tabIndex={-1}>
          <OutcomeReport outcome={outcome} isEmailSetUp={isEmailSetUp} />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="rv-notice mb-6" data-tone="bad">
          {error}
        </p>
      ) : null}

      {groups.length === 0 ? (
        <p className="border-t border-(--ap-hairline) py-10">
          {outcome ? 'Nobody else is waiting.' : 'Nothing is waiting.'} When you
          move an applicant to another stage, they show here.
        </p>
      ) : (
        <>
          <div className="space-y-10">
            {groups.map((group) => (
              <GroupPicker
                key={group.stage}
                group={group}
                picked={picked}
                onPick={pick}
              />
            ))}
          </div>
          <div className="rv-release-bar">
            <p role="status">
              {total === 0
                ? 'Pick who to release.'
                : `${people(total)} picked.`}
            </p>
            <button
              type="button"
              className="rv-button rv-button-primary"
              disabled={total === 0}
              onClick={() => dialogRef.current?.showModal()}
            >
              Review and release
            </button>
          </div>
        </>
      )}

      <dialog
        ref={dialogRef}
        className="rv-dialog"
        aria-labelledby="release-title"
        // Escape would hide a release that is already running.
        onCancel={(event) => isPending && event.preventDefault()}
      >
        <h2 id="release-title" className="ap-display rv-heading">
          {isEmailSetUp
            ? `Release to ${people(total)} and email them?`
            : `Release to ${people(total)}?`}
        </h2>
        <ul className="mt-3 space-y-3">
          {chosen.map(({ stage, copy, people: ready }) => (
            <li key={stage}>
              <strong>
                {people(ready.length)} {ready.length === 1 ? 'sees' : 'see'} “
                {copy.label}”
              </strong>
              <span className="ap-muted block wrap-anywhere">
                {ready.map(({ name }) => name).join(', ')}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4">
          {isEmailSetUp
            ? 'The emails go out right away and can’t be taken back.'
            : 'They can see it right away, so it can’t be taken back. No email goes out.'}
        </p>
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
            disabled={isPending || total === 0}
            onClick={release}
          >
            {isPending
              ? 'Releasing'
              : `Release ${total} ${total === 1 ? 'decision' : 'decisions'}`}
          </button>
        </div>
      </dialog>
    </>
  );
}

function GroupPicker({
  group: { stage, copy, people: waiting },
  picked,
  onPick,
}: {
  group: Group;
  picked: ReadonlySet<string>;
  onPick: (ids: string[], isPicked: boolean) => void;
}) {
  const count = waiting.filter(({ id }) => picked.has(id)).length;
  const allRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (allRef.current) {
      allRef.current.indeterminate = count > 0 && count < waiting.length;
    }
  }, [count, waiting.length]);

  return (
    <section aria-labelledby={`release-${stage}`}>
      <h2 id={`release-${stage}`} className="ap-display rv-heading mb-2">
        {copy.label}
      </h2>
      <div className="grid gap-x-10 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="lg:order-2">
          <h3 className="rv-label">What they will read on their page</h3>
          <div className="rv-message">
            <p className="ap-display text-lg">{copy.heading}</p>
            <p className="ap-prose mt-1">{copy.body}</p>
            {copy.ctaLabel && copy.ctaUrl ? (
              <p className="mt-2 wrap-anywhere">
                Button: {copy.ctaLabel}{' '}
                <span className="ap-muted">({copy.ctaUrl})</span>
              </p>
            ) : null}
          </div>
        </div>
        <fieldset className="min-w-0">
          <legend className="sr-only">Release {copy.label} to</legend>
          {waiting.length > 1 ? (
            <label className="rv-check font-semibold">
              <input
                ref={allRef}
                type="checkbox"
                checked={count === waiting.length}
                onChange={(event) =>
                  onPick(
                    waiting.map(({ id }) => id),
                    event.target.checked,
                  )
                }
              />
              Everyone ({waiting.length})
            </label>
          ) : null}
          <ul>
            {waiting.map(({ id, name, email, sees }) => (
              <li key={id} className="border-t border-(--ap-hairline)">
                <label className="rv-check">
                  <input
                    type="checkbox"
                    checked={picked.has(id)}
                    onChange={(event) => onPick([id], event.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="block wrap-anywhere">{name}</span>
                    <span className="rv-small ap-muted block wrap-anywhere">
                      {email}
                      {sees ? (
                        <span className="block">Now sees “{sees}”</span>
                      ) : null}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </div>
    </section>
  );
}

const SKIPPED: Record<ReleaseResult['skipped'][number]['reason'], string> = {
  changed: 'changed since you looked. Another officer moved them.',
  alreadyReleased: 'already released, so nothing changed.',
  missing: 'no longer in this cycle.',
};

function OutcomeReport({
  outcome: { result, groups },
  isEmailSetUp,
}: {
  outcome: Outcome;
  isEmailSetUp: boolean;
}) {
  const names = new Map(
    groups.flatMap((group) => group.people.map(({ id, name }) => [id, name])),
  );
  const released = new Set(result.released);
  return (
    <div className="rv-notice mb-8 space-y-3">
      <h2 className="font-semibold">
        {released.size === 0
          ? 'Nobody was released.'
          : `Released to ${people(released.size)}.`}
      </h2>
      {released.size > 0 ? (
        <>
          <ul>
            {groups.map(({ stage, copy, people: ready }) => {
              const done = ready.filter(({ id }) => released.has(id));
              return done.length > 0 ? (
                <li key={stage} className="wrap-anywhere">
                  {copy.label}: {done.map(({ name }) => name).join(', ')}
                </li>
              ) : null;
            })}
          </ul>
          <p>
            {isEmailSetUp
              ? 'Their emails are going out now.'
              : 'No email was sent, because email is not set up on this site yet.'}
          </p>
        </>
      ) : null}
      {result.skipped.length > 0 ? (
        <div>
          <h3 className="font-semibold">
            {result.skipped.length === 1
              ? '1 person was skipped'
              : `${result.skipped.length} people were skipped`}
          </h3>
          <ul>
            {result.skipped.map(({ applicationId, reason }) => (
              <li key={applicationId}>
                <Link
                  href={`/review/${applicationId}`}
                  prefetch={false}
                  className="ap-link"
                >
                  {names.get(applicationId) ?? 'An applicant'}
                </Link>
                : {SKIPPED[reason]}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
