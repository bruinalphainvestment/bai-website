import type { Stage, StageCopy } from '@/lib/portal/types';

import { AllCheckbox } from '../../_components/all-checkbox';

type Applicant = {
  id: string;
  stage: Stage;
  name: string;
  email: string;
  /** What they see now. */
  sees: string | null;
};

/** Everyone who is waiting for one and the same decision. */
export type Group = { stage: Stage; copy: StageCopy; applicants: Applicant[] };

export function GroupPicker({
  group: { stage, copy, applicants },
  isTicked,
  onTick,
}: {
  group: Group;
  isTicked: (id: string) => boolean;
  onTick: (applicants: Applicant[], isTicked: boolean) => void;
}) {
  return (
    <section
      aria-labelledby={`release-${stage}`}
      className="grid gap-x-10 gap-y-3 lg:grid-cols-[minmax(0,1fr)_30%]"
    >
      <h2
        id={`release-${stage}`}
        className="ap-display rv-heading max-lg:order-first lg:col-span-2"
      >
        {copy.label}
      </h2>
      <fieldset className="min-w-0">
        <legend className="sr-only">Release {copy.label} to</legend>
        {applicants.length > 1 ? (
          <label className="rv-check font-semibold">
            <AllCheckbox
              ticked={applicants.filter(({ id }) => isTicked(id)).length}
              total={applicants.length}
              onTick={(isAll) => onTick(applicants, isAll)}
            />
            Select all {applicants.length}
          </label>
        ) : null}
        <ul className="border-b border-(--ap-hairline)">
          {applicants.map((applicant) => (
            <li key={applicant.id} className="border-t border-(--ap-hairline)">
              <label className="rv-check">
                <input
                  type="checkbox"
                  checked={isTicked(applicant.id)}
                  onChange={(event) =>
                    onTick([applicant], event.target.checked)
                  }
                />
                <span className="rv-release-row">
                  <span className="wrap-anywhere">{applicant.name}</span>
                  <span className="rv-small ap-muted wrap-anywhere">
                    {applicant.email}
                  </span>
                  <span className="rv-small ap-muted">
                    {applicant.sees
                      ? `Currently shown: ${applicant.sees}`
                      : null}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="rv-message rv-small max-lg:order-first">
        <h3 className="ap-muted">Message to applicants</h3>
        <p className="mt-1 font-semibold">{copy.heading}</p>
        <p className="ap-prose">{copy.body}</p>
        {copy.ctaLabel && copy.ctaUrl ? (
          <p className="mt-1 wrap-anywhere">
            Button: {copy.ctaLabel}{' '}
            <span className="ap-muted">({copy.ctaUrl})</span>
          </p>
        ) : null}
      </div>
    </section>
  );
}
