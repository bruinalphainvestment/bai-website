'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';

/** Emails and history, out of the way until an email needs someone. */
export function Activity({
  hasFailedEmail,
  children,
}: {
  hasFailedEmail: boolean;
  children: React.ReactNode;
}) {
  // As it was at first: a retry that works must not close it over its result.
  const [isOpen] = useState(hasFailedEmail);
  return (
    <details open={isOpen} className="rv-section rv-activity">
      <summary>
        <h2 className="font-semibold">Activity</h2>
        {hasFailedEmail ? (
          <span className="rv-small rv-status" data-tone="bad">
            Email needs attention
          </span>
        ) : null}
        <ChevronDown size={18} aria-hidden />
      </summary>
      {children}
    </details>
  );
}
