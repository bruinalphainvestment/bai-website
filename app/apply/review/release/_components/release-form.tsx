'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

import { count } from '@/lib/portal/format';
import type { Stage } from '@/lib/portal/types';

import { releaseAction } from '../../actions';
import {
  GroupPicker,
  type Applicant,
  type Group,
  type Picks,
} from './group-picker';
import { OutcomeReport, type Outcome } from './outcome-report';

/** Select, read who gets what, confirm. Nothing starts out selected: it can't be undone. */
export function ReleaseForm({
  groups,
  isEmailSetUp,
  userId,
}: {
  groups: Group[];
  isEmailSetUp: boolean;
  userId: string;
}) {
  const [picks, setPicks] = useState<Picks>(new Map());
  /** Names of applicants whose stage changed after they were selected. */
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

  // A pick is an applicant and a decision. When the page updates and the
  // decision is another one, the pick doesn't carry over.
  const stageNow = new Map(
    groups.flatMap(({ stage, applicants }) =>
      applicants.map(({ id }) => [id, stage] as const),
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

  const pick = (stage: Stage, picked: Applicant[], isPicked: boolean) => {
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
          applicants: group.applicants.filter(({ id }) => picks.has(id)),
        }))
        .filter((group) => group.applicants.length > 0),
    );
    dialogRef.current?.showModal();
  };
  const total = confirming.reduce(
    (sum, { applicants }) => sum + applicants.length,
    0,
  );

  const release = () => {
    setError(null);
    // The page updates before the answer is here, and these are no surprise.
    setPicks(new Map());
    startTransition(async () => {
      try {
        const result = await releaseAction({
          account: userId,
          applications: confirming.flatMap(({ stage, applicants }) =>
            applicants.map(({ id }) => ({ applicationId: id, stage })),
          ),
        });
        dialogRef.current?.close();
        if (!result || result === 'noCycle') {
          setPicks(picks);
          setError(
            `No decisions were released. ${
              result
                ? 'There is no current application cycle.'
                : 'Reload the page before trying again.'
            }`,
          );
          return;
        }
        setOutcome({ result, groups: confirming });
      } catch {
        dialogRef.current?.close();
        setPicks(picks);
        setError(
          'The release could not be confirmed. Reload the page before trying again.',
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
          No longer selected: {dropped.join(', ')}. The stage changed after you
          selected {dropped.length === 1 ? 'this applicant' : 'them'}.
        </p>
      ) : null}

      {groups.length === 0 ? (
        <p className="border-t border-(--ap-hairline) py-10">
          No decisions are waiting to be released.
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
          <div className="rv-action-bar">
            <p role="status" className="tabular-nums">
              {picks.size === 0 ? 'None selected' : `${picks.size} selected`}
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
          Release {count(total, 'decision')}?
        </h2>
        <ul className="mt-3 space-y-3">
          {confirming.map(({ stage, copy, applicants }) => (
            <li key={stage}>
              <strong>
                {copy.label}: {count(applicants.length, 'applicant')}
              </strong>
              <span className="ap-muted block wrap-anywhere">
                {applicants.map(({ name }) => name).join(', ')}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4">
          {isEmailSetUp
            ? 'Applicants are emailed immediately. This cannot be undone.'
            : 'Applicants can see the decision immediately. This cannot be undone.'}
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
