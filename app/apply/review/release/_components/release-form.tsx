'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

import { count } from '@/lib/portal/format';

import { ConfirmDialog } from '../../_components/confirm-dialog';
import { useTicks } from '../../_components/use-ticks';
import { NO_TICKS, toSeenStages, withTicks } from '../../_lib/ticks';
import { releaseAction } from '../../actions';
import { GroupPicker, type Group } from './group-picker';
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
  const [ticks, setTicks] = useTicks(
    groups.flatMap(({ applicants }) => applicants),
  );
  const { ticked, dropped } = ticks;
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

  const confirm = () => {
    setTicks({ ticked, dropped: [] });
    setConfirming(
      groups
        .map((group) => ({
          ...group,
          applicants: group.applicants.filter(({ id }) => ticked.has(id)),
        }))
        .filter((group) => group.applicants.length > 0),
    );
    dialogRef.current?.showModal();
  };
  const releasing = confirming.flatMap(({ applicants }) => applicants);

  const release = () => {
    setError(null);
    // The page updates before the answer is here, and these are no surprise.
    setTicks({ ...NO_TICKS, dropped });
    const fail = (text: string) => {
      setTicks((current) => ({ ...current, ticked }));
      setError(text);
    };
    startTransition(async () => {
      try {
        const result = await releaseAction({
          account: userId,
          applications: toSeenStages(releasing),
        });
        dialogRef.current?.close();
        if (!result || result === 'noCycle') {
          fail(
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
        fail(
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
          No longer selected: {dropped.map(({ name }) => name).join(', ')}. The
          stage changed after you selected{' '}
          {dropped.length === 1 ? 'this applicant' : 'them'}.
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
                isTicked={(id) => ticked.has(id)}
                onTick={(applicants, isTicked) =>
                  setTicks(withTicks(ticks, applicants, isTicked))
                }
              />
            ))}
          </div>
          <div className="rv-action-bar">
            <p role="status" className="tabular-nums">
              {ticked.size === 0 ? 'None selected' : `${ticked.size} selected`}
            </p>
            <button
              type="button"
              className="rv-button rv-button-primary"
              disabled={ticked.size === 0}
              onClick={confirm}
            >
              Review and release
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        ref={dialogRef}
        title={`Release ${count(releasing.length, 'decision')}?`}
        action={
          isPending
            ? 'Releasing'
            : `Release ${count(releasing.length, 'decision')}`
        }
        isPending={isPending}
        isDisabled={releasing.length === 0}
        onConfirm={release}
      >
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
      </ConfirmDialog>
    </>
  );
}
