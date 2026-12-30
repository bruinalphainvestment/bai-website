'use client';

import { useState, useTransition } from 'react';

import type { ApplicationDetail } from '@/lib/portal/data/applicants';
import { formatDayAndTime } from '@/lib/portal/format';
import type { StageLabels } from '@/lib/portal/stages';
import type { Stage } from '@/lib/portal/types';

import { retryEmailAction, type RetryResult } from '../../actions';

type Email = ApplicationDetail['emails'][number];

const RESULTS: Record<RetryResult, string> = {
  sent: 'Email sent.',
  skipped: 'Not sent. Email is not set up.',
  wait: 'The mail service is busy. Try again in a minute.',
  notSent: 'The email was not sent. Try again in a few minutes.',
  nothingToDo: 'This email was already sent or is being sent.',
  refused: 'The email was not sent. Reload the page before trying again.',
};

function describe({ status, sentAt }: Email): string {
  switch (status) {
    case 'sent':
      return sentAt ? `Sent ${formatDayAndTime(sentAt)}` : 'Sent';
    case 'queued':
    case 'sending':
      return 'Sending';
    case 'failed':
      // Refused by the mail service, or never tried.
      return 'Not sent';
    case 'unknown':
      return 'Delivery not confirmed. Resending may deliver it twice.';
    case 'skipped':
      return 'Not sent. Email was not set up.';
  }
}

function title(kind: Email['kind'], labels: StageLabels): string {
  return kind === 'received'
    ? 'Application received'
    : `Status update: ${labels[kind.slice('update:'.length) as Stage]}`;
}

/** What the applicant was emailed. An admin can send one again when it didn't go out. */
export function EmailList({
  applicationId,
  emails,
  labels,
  isAdmin,
  userId,
}: {
  applicationId: string;
  emails: Email[];
  labels: StageLabels;
  isAdmin: boolean;
  userId: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const retry = (emailId: string) => {
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await retryEmailAction({
          account: userId,
          applicationId,
          emailId,
        });
        setMessage(RESULTS[result]);
      } catch {
        setMessage('The request failed. Check your connection and try again.');
      }
    });
  };

  return (
    <section aria-labelledby="emails-heading">
      <h3 id="emails-heading" className="rv-small ap-muted">
        Emails
      </h3>
      {emails.length === 0 ? <p>None</p> : null}
      <ul className="mt-1 space-y-2">
        {emails.map((email) => (
          <li key={email.id}>
            <p>{title(email.kind, labels)}</p>
            <p className="rv-small ap-muted">
              {describe(email)}
              {email.error && email.status !== 'unknown'
                ? ` (${email.error})`
                : null}
            </p>
            {isAdmin && email.status !== 'sent' ? (
              <button
                type="button"
                className="rv-link rv-small"
                disabled={isPending}
                onClick={() => retry(email.id)}
              >
                {isPending ? 'Sending' : 'Resend email'}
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
