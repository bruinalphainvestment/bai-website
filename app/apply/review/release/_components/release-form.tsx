'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

import { count, people } from '@/lib/portal/format';
import type { Stage } from '@/lib/portal/types';

import { releaseAction } from '../../actions';
import {
  GroupPicker,
  type Group,
  type Person,
  type Picks,
} from './group-picker';
import { OutcomeReport, type Outcome } from './outcome-report';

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
            {isPending ? 'Releasing' : `Release ${count(total, 'decision')}`}
          </button>
        </div>
      </dialog>
    </>
  );
}
