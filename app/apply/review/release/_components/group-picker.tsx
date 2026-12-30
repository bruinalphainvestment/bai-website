import { useEffect, useRef } from 'react';

import type { Stage, StageCopy } from '@/lib/portal/types';

export type Person = {
  id: string;
  name: string;
  email: string;
  /** What they see now. */
  sees: string | null;
};

/** Everyone who is waiting for one and the same decision. */
export type Group = { stage: Stage; copy: StageCopy; people: Person[] };

/** By application id: the decision that was picked for them. */
export type Picks = ReadonlyMap<string, { stage: Stage; name: string }>;

export function GroupPicker({
  group: { stage, copy, people: waiting },
  picks,
  onPick,
}: {
  group: Group;
  picks: Picks;
  onPick: (people: Person[], isPicked: boolean) => void;
}) {
  const picked = waiting.filter(({ id }) => picks.has(id)).length;
  const allRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (allRef.current) {
      allRef.current.indeterminate = picked > 0 && picked < waiting.length;
    }
  }, [picked, waiting.length]);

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
                checked={picked === waiting.length}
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
