import type { Officer } from '@/lib/portal/data/officers';
import type { OfficerRole } from '@/lib/portal/types';

const ROLE_LABELS: Record<OfficerRole, string> = {
  admin: 'Admin',
  reviewer: 'Reviewer',
};

export function OfficerTable({
  officers,
  myEmail,
  isPending,
  onChangeRole,
  onRemove,
}: {
  officers: Officer[];
  myEmail: string;
  isPending: boolean;
  onChangeRole: (officer: Officer, role: OfficerRole) => void;
  onRemove: (officer: Officer) => void;
}) {
  // As in the applicant table, `display: grid` needs the roles spelled out.
  return (
    <table role="table" className="rv-officers" aria-labelledby="officer-list">
      <thead role="rowgroup">
        <tr role="row">
          {['Officer', 'Role', 'Added by', 'Actions'].map((label) => (
            <th key={label} role="columnheader" scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {officers.map((officer) => {
          const { email, name, role, addedBy, isFixed } = officer;
          const isMe = email === myEmail;
          const who = name ?? email;
          const otherRole = role === 'admin' ? 'reviewer' : 'admin';
          return (
            <tr key={email} role="row">
              <td role="cell">
                <span className="font-semibold wrap-anywhere">{who}</span>
                {isMe ? <span className="ap-muted"> (you)</span> : null}
                {name ? (
                  <span className="rv-small ap-muted block wrap-anywhere">
                    {email}
                  </span>
                ) : null}
              </td>
              <td role="cell">{ROLE_LABELS[role]}</td>
              <td role="cell" className="rv-small ap-muted wrap-anywhere">
                {addedBy ? (
                  <>
                    <span className="lg:hidden">Added by </span>
                    {addedBy}
                  </>
                ) : isFixed ? (
                  'Server settings'
                ) : null}
              </td>
              <td role="cell" className="flex flex-wrap items-center gap-x-5">
                {isFixed || isMe ? (
                  <span className="rv-small ap-muted">
                    {isFixed
                      ? 'Cannot be changed here'
                      : 'Another admin can change your role'}
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      className="rv-link"
                      aria-label={`Make ${otherRole}: ${who}`}
                      disabled={isPending}
                      onClick={() => onChangeRole(officer, otherRole)}
                    >
                      Make {otherRole}
                    </button>
                    <button
                      type="button"
                      className="rv-link"
                      aria-label={`Remove ${who}`}
                      disabled={isPending}
                      onClick={() => onRemove(officer)}
                    >
                      Remove
                    </button>
                  </>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
