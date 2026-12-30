'use client';

import { useRef, useState, useTransition } from 'react';

import type { Officer } from '@/lib/portal/data/officers';
import { count } from '@/lib/portal/format';
import type { OfficerRole } from '@/lib/portal/types';

import {
  addOfficerAction,
  changeRoleAction,
  removeOfficerAction,
  type OfficerActionResult,
} from '../../actions';

type Reason = Extract<OfficerActionResult, { ok: false }>['reason'];

const REASONS: Record<Reason, string> = {
  invalid: 'Enter a full email address, like name@g.ucla.edu.',
  exists: 'They are already on the list. Change their role there.',
  missing: 'They are no longer on the list. Another admin removed them.',
  self: 'You can’t remove yourself or give up your own admin role. Ask another admin to do it.',
  lastAdmin: 'They are the only admin. Make someone else an admin first.',
  fixed:
    'This admin is set in the site’s server settings (PORTAL_ADMIN_EMAILS), so they can only be changed there.',
  forbidden: 'You are no longer an admin, so nothing was changed.',
};
const ROLE_LABELS: Record<OfficerRole, string> = {
  admin: 'Admin',
  reviewer: 'Reviewer',
};

type Message = { isError: boolean; text: string };

export function OfficerManager({
  officers,
  myEmail,
}: {
  officers: Officer[];
  myEmail: string;
}) {
  const [isPending, startTransition] = useTransition();
  /** About a change in the list. The form shows its own. */
  const [message, setMessage] = useState<Message | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Officer | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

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
        failure = 'That did not work. Check your connection and try again.';
      }
      if (failure) onError(failure);
      else setMessage({ isError: false, text: done });
    });
  };
  const inList = (text: string) => setMessage({ isError: true, text });

  const add = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email')).trim();
    run(
      async () => {
        const result = await addOfficerAction({
          email,
          name: String(form.get('name')),
          role: form.get('role') === 'admin' ? 'admin' : 'reviewer',
        });
        if (result.ok) formRef.current?.reset();
        return result;
      },
      `Added ${email}. They can sign in now.`,
      setFormError,
    );
  };

  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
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
        <ul>
          {officers.map((officer) => {
            const { email, name, role, addedBy, isFixed } = officer;
            const isMe = email === myEmail;
            const who = name ?? email;
            const otherRole = role === 'admin' ? 'reviewer' : 'admin';
            return (
              <li
                key={email}
                className="grid items-center gap-x-6 gap-y-1 border-t border-(--ap-hairline) py-3 sm:grid-cols-[minmax(0,1fr)_auto]"
              >
                <div className="min-w-0">
                  <p className="font-semibold wrap-anywhere">
                    {who}
                    {isMe ? (
                      <span className="ap-muted font-normal"> (you)</span>
                    ) : null}
                  </p>
                  <p className="rv-small ap-muted wrap-anywhere">
                    {ROLE_LABELS[role]}
                    {name ? `, ${email}` : null}
                    {addedBy ? `, added by ${addedBy}` : null}
                  </p>
                </div>
                {isFixed ? (
                  <p className="rv-small ap-muted sm:max-w-52 sm:text-right">
                    Set in the site’s server settings.
                  </p>
                ) : isMe ? (
                  <p className="rv-small ap-muted sm:max-w-52 sm:text-right">
                    Another admin can change your role.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rv-button"
                      aria-label={`Make ${otherRole}: ${who}`}
                      disabled={isPending}
                      onClick={() =>
                        run(
                          () => changeRoleAction({ email, role: otherRole }),
                          `${who} is now ${otherRole === 'admin' ? 'an admin' : 'a reviewer'}.`,
                          inList,
                        )
                      }
                    >
                      Make {otherRole}
                    </button>
                    <button
                      type="button"
                      className="rv-button"
                      aria-label={`Remove ${who}`}
                      disabled={isPending}
                      onClick={() => {
                        setRemoving(officer);
                        dialogRef.current?.showModal();
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="add-officer" className="max-lg:order-first">
        <h2 id="add-officer" className="ap-display rv-heading mb-2">
          Add an officer
        </h2>
        {/* The server checks the email, and its answer is the one shown. */}
        <form ref={formRef} onSubmit={add} noValidate className="space-y-3">
          <div>
            <label htmlFor="officer-email" className="rv-label">
              Google account email
            </label>
            <input
              id="officer-email"
              name="email"
              type="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="rv-input"
              aria-invalid={formError ? true : undefined}
              aria-describedby={
                formError ? 'officer-error officer-help' : 'officer-help'
              }
            />
            {formError ? (
              <p
                id="officer-error"
                role="alert"
                className="ap-error-text rv-small mt-1 font-semibold"
              >
                {formError}
              </p>
            ) : null}
            <p id="officer-help" className="rv-small ap-muted mt-1">
              They sign in with exactly this Google account. Another address of
              theirs won’t work.
            </p>
          </div>
          <div>
            <label htmlFor="officer-name" className="rv-label">
              Name <span className="ap-muted font-normal">(optional)</span>
            </label>
            <input
              id="officer-name"
              name="name"
              autoComplete="off"
              maxLength={200}
              className="rv-input"
            />
          </div>
          <div>
            <label htmlFor="officer-role" className="rv-label">
              Role
            </label>
            <select
              id="officer-role"
              name="role"
              defaultValue="reviewer"
              className="rv-input rv-select"
            >
              <option value="reviewer">Reviewer</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <button
            type="submit"
            className="rv-button rv-button-primary"
            disabled={isPending}
          >
            Add officer
          </button>
        </form>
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
          They lose access right away. Their scores and notes stay.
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
                () => removeOfficerAction(email),
                `Removed ${name ?? email}.`,
                inList,
              );
            }}
          >
            Remove
          </button>
        </div>
      </dialog>
    </div>
  );
}
