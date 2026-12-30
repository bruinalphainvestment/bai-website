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
/** By application id: the decision that was picked for them. */
type Picks = ReadonlyMap<string, { stage: Stage; name: string }>;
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
  const [picks, setPicks] = useState<Picks>(new Map());
  /** Names of people whose stage changed after they were picked. */
  const [dropped, setDropped] = useState<string[]>([]);
  /** What the dialog shows is what is sent, whatever the page does behind it. */
  const [confirming, setConfirming] = useState<Group[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outcome) outcomeRef.current?.focus();
  }, [outcome]);

  // A pick is a person and a decision. When the page updates and the decision
  // is another one, the pick doesn't carry over.
  const stageNow = new Map(
    groups.flatMap(({ stage, people: waiting }) =>
      waiting.map(({ id }) => [id, stage] as const),
    ),
  );
  const stale = [...picks].filter(
    ([id, { stage }]) => stageNow.get(id) !== stage,
  );
  if (stale.length > 0) {
    const staleIds = new Set(stale.map(([id]) => id));
    setPicks(new Map([...picks].filter(([id]) => !staleIds.has(id))));
    setDropped([...dropped, ...stale.map(([, { name }]) => name)]);
  }

  const pick = (stage: Stage, picked: Person[], isPicked: boolean) => {
    const next = new Map(picks);
    for (const { id, name } of picked) {
      if (isPicked) next.set(id, { stage, name });
      else next.delete(id);
    }
    setPicks(next);
  };

  const confirm = () => {
    setDropped([]);
    setConfirming(
      groups
        .map((group) => ({
          ...group,
          people: group.people.filter(({ id }) => picks.has(id)),
        }))
        .filter((group) => group.people.length > 0),
    );
    dialogRef.current?.showModal();
  };
  const total = confirming.reduce((sum, group) => sum + group.people.length, 0);

  const release = () => {
    setError(null);
    // The page updates before the answer is here, and these are no surprise.
    setPicks(new Map());
    startTransition(async () => {
      try {
        const result = await releaseAction(
          confirming.flatMap(({ stage, people: ready }) =>
            ready.map(({ id }) => ({ applicationId: id, stage })),
          ),
        );
        dialogRef.current?.close();
        if (!result) {
          setPicks(picks);
          setError('Nothing was released: no application cycle is current.');
          return;
        }
        setOutcome({ result, groups: confirming });
      } catch {
        dialogRef.current?.close();
        setPicks(picks);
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

      {dropped.length > 0 ? (
        <p role="alert" className="rv-notice mb-6 wrap-anywhere">
          <strong>No longer picked: {dropped.join(', ')}.</strong> Someone moved
          or released them after you picked them. If they are still in the list,
          check their new stage before you pick them again.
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
                picks={picks}
                onPick={(picked, isPicked) =>
                  pick(group.stage, picked, isPicked)
                }
              />
            ))}
          </div>
          <div className="rv-release-bar">
            <p role="status">
              {picks.size === 0
                ? 'Pick who to release.'
                : `${people(picks.size)} picked.`}
            </p>
            <button
              type="button"
              className="rv-button rv-button-primary"
              disabled={picks.size === 0}
              onClick={confirm}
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
          {confirming.map(({ stage, copy, people: ready }) => (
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
  picks,
  onPick,
}: {
  group: Group;
  picks: Picks;
  onPick: (people: Person[], isPicked: boolean) => void;
}) {
  const count = waiting.filter(({ id }) => picks.has(id)).length;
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
                onChange={(event) => onPick(waiting, event.target.checked)}
              />
              Everyone ({waiting.length})
            </label>
          ) : null}
          <ul>
            {waiting.map((person) => (
              <li key={person.id} className="border-t border-(--ap-hairline)">
                <label className="rv-check">
                  <input
                    type="checkbox"
                    checked={picks.has(person.id)}
                    onChange={(event) => onPick([person], event.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="block wrap-anywhere">{person.name}</span>
                    <span className="rv-small ap-muted block wrap-anywhere">
                      {person.email}
                      {person.sees ? (
                        <span className="block">Now sees “{person.sees}”</span>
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
