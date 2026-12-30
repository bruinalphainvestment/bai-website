'use client';

import { useState, useTransition } from 'react';

import type { ApplicationDetail } from '@/lib/portal/data/applicants';
import { formatDayAndTime } from '@/lib/portal/format';
import type { Stage } from '@/lib/portal/types';

import { retryEmailAction, type RetryResult } from '../../actions';

type Email = ApplicationDetail['emails'][number];

const RESULTS: Record<RetryResult, string> = {
  sent: 'Sent.',
  skipped: 'Not sent: email is not set up on this site yet.',
  wait: 'Not sent: the mail service is busy. Try again in a minute.',
  notSent: 'It did not go through. Try again in a few minutes.',
  nothingToDo: 'Nothing was sent. It has gone out already, or is on its way.',
};

function describe({ status, sentAt }: Email): string {
  switch (status) {
    case 'sent':
      return sentAt ? `Sent ${formatDayAndTime(sentAt)}` : 'Sent';
    case 'queued':
    case 'sending':
      return 'On its way. Reload in a minute to check.';
    case 'failed':
      // Refused by the mail service, or never tried.
      return 'It did not go out. An admin can send it again.';
    case 'unknown':
      return 'We can’t tell if it arrived. Sending again may deliver it twice.';
    case 'skipped':
      return 'Not sent: email was not set up on this site.';
  }
}

function title(kind: Email['kind'], labels: Record<Stage, string>): string {
  return kind === 'received'
    ? 'We have your application'
    : `News, for ${labels[kind.slice('update:'.length) as Stage]}`;
}

/** What the applicant was emailed. An admin can send one again when it didn't go out. */
export function EmailList({
  applicationId,
  emails,
  labels,
  isAdmin,
}: {
  applicationId: string;
  emails: Email[];
  labels: Record<Stage, string>;
  isAdmin: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const retry = (emailId: string) => {
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await retryEmailAction({ applicationId, emailId });
        setMessage(RESULTS[result]);
      } catch {
        setMessage('That did not work. Check your connection and try again.');
      }
    });
  };

  return (
    <section aria-labelledby="emails-heading" className="rv-section">
      <h2 id="emails-heading" className="ap-display rv-heading mb-2">
        Emails
      </h2>
      {emails.length === 0 ? <p className="ap-muted">None yet.</p> : null}
      <ul className="space-y-2">
        {emails.map((email) => (
          <li key={email.id}>
            <p className="font-semibold">{title(email.kind, labels)}</p>
            <p className="rv-small ap-muted">
              {describe(email)}
              {email.error ? ` (${email.error})` : null}
            </p>
            {isAdmin && email.status !== 'sent' ? (
              <button
                type="button"
                className="rv-link rv-small"
                disabled={isPending}
                onClick={() => retry(email.id)}
              >
                {isPending ? 'Sending' : 'Send again'}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <p role="status" className="rv-small mt-1">
        {message}
      </p>
    </section>
  );
}
