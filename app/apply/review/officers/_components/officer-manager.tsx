'use client';

import { useRef, useState, useTransition } from 'react';

import type { Officer } from '@/lib/portal/data/officers';
import { count } from '@/lib/portal/format';

import {
  addOfficerAction,
  changeRoleAction,
  removeOfficerAction,
  type OfficerActionResult,
} from '../../actions';
import { AddOfficerForm } from './add-officer-form';
import { OfficerTable } from './officer-table';

type Reason = Extract<OfficerActionResult, { ok: false }>['reason'];

const REASONS: Record<Reason, string> = {
  invalid: 'Enter a complete email address, such as name@g.ucla.edu.',
  exists: 'This officer is already on the list. Change the role there.',
  missing: 'This officer is no longer on the list.',
  self: 'You cannot remove yourself or change your own role. Ask another admin.',
  lastAdmin: 'This is the only admin. Make another officer an admin first.',
  fixed:
    'This admin is set in the server settings (PORTAL_ADMIN_EMAILS) and can only be changed there.',
  forbidden: 'You are no longer an admin. No change was made.',
  account: 'No change was made. Reload the page before trying again.',
};

type Message = { isError: boolean; text: string };

export function OfficerManager({
  officers,
  myEmail,
  userId,
}: {
  officers: Officer[];
  myEmail: string;
  userId: string;
}) {
  const [isPending, startTransition] = useTransition();
  /** About a change in the list. The form shows its own. */
  const [message, setMessage] = useState<Message | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Officer | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const run = (
    change: () => Promise<OfficerActionResult>,
    done: string,
    onError: (text: string) => void,
  ) => {
    setMessage(null);
    setFormError(null);
    startTransition(async () => {
      let failure: string | null;
      try {
        const result = await change();
        failure = result.ok ? null : REASONS[result.reason];
      } catch {
        failure =
          'The change could not be saved. Check your connection and try again.';
      }
      if (failure) onError(failure);
      else setMessage({ isError: false, text: done });
    });
  };
  const inList = (text: string) => setMessage({ isError: true, text });

  return (
    <div className="space-y-8">
      <AddOfficerForm
        error={formError}
        isPending={isPending}
        onAdd={(officer, onDone) =>
          run(
            async () => {
              const result = await addOfficerAction({
                account: userId,
                ...officer,
              });
              if (result.ok) onDone();
              return result;
            },
            `Added ${officer.email}.`,
            setFormError,
          )
        }
      />

      <section aria-labelledby="officer-list">
        <h2 id="officer-list" className="ap-display rv-heading mb-2">
          {count(officers.length, 'officer')}
        </h2>
        <div aria-live="polite">
          {message ? (
            <p
              className="rv-notice mb-3 wrap-anywhere"
              data-tone={message.isError ? 'bad' : undefined}
            >
              {message.text}
            </p>
          ) : null}
        </div>
        <OfficerTable
          officers={officers}
          myEmail={myEmail}
          isPending={isPending}
          onChangeRole={({ email, name }, role) =>
            run(
              () => changeRoleAction({ account: userId, email, role }),
              `${name ?? email} is now ${role === 'admin' ? 'an admin' : 'a reviewer'}.`,
              inList,
            )
          }
          onRemove={(officer) => {
            setRemoving(officer);
            dialogRef.current?.showModal();
          }}
        />
      </section>

      <dialog
        ref={dialogRef}
        className="rv-dialog"
        aria-labelledby="remove-title"
      >
        <h2 id="remove-title" className="ap-display rv-heading wrap-anywhere">
          Remove {removing?.name ?? removing?.email}?
        </h2>
        <p className="mt-2">
          Access ends immediately. Scores and notes are kept.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            className="rv-button"
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rv-button rv-button-primary"
            onClick={() => {
              dialogRef.current?.close();
              if (!removing) return;
              const { email, name } = removing;
              run(
                () => removeOfficerAction({ account: userId, email }),
                `Removed ${name ?? email}.`,
                inList,
              );
            }}
          >
            Remove officer
          </button>
        </div>
      </dialog>
    </div>
  );
}
