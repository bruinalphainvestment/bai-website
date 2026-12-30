import { useRef } from 'react';

import type { OfficerRole } from '@/lib/portal/types';

export type NewOfficer = { email: string; name: string; role: OfficerRole };

export function AddOfficerForm({
  error,
  isPending,
  onAdd,
}: {
  error: string | null;
  isPending: boolean;
  /** `onDone` empties the form. */
  onAdd: (officer: NewOfficer, onDone: () => void) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onAdd(
      {
        email: String(form.get('email')).trim(),
        name: String(form.get('name')),
        role: form.get('role') === 'admin' ? 'admin' : 'reviewer',
      },
      () => formRef.current?.reset(),
    );
  };

  return (
    <section aria-labelledby="add-officer">
      <h2 id="add-officer" className="ap-display rv-heading mb-3">
        Add an officer
      </h2>
      {/* The server checks the email, and its answer is the one shown. */}
      <form
        ref={formRef}
        onSubmit={submit}
        noValidate
        className="grid items-end gap-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,16rem)_9rem_auto] lg:justify-start"
      >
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
            aria-invalid={error ? true : undefined}
            aria-describedby={
              error ? 'officer-error officer-help' : 'officer-help'
            }
          />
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
          className="rv-button rv-button-primary max-lg:justify-self-start"
          disabled={isPending}
        >
          Add officer
        </button>
        <div className="rv-small max-lg:order-first lg:col-span-full">
          {error ? (
            <p
              id="officer-error"
              role="alert"
              className="ap-error-text font-semibold"
            >
              {error}
            </p>
          ) : null}
          <p id="officer-help" className="ap-muted">
            The officer must sign in with this Google account.
          </p>
        </div>
      </form>
    </section>
  );
}
