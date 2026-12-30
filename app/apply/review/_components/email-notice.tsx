'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { count } from '@/lib/portal/format';

import { resendAction } from '../actions';
import type { Undelivered } from '../_lib/emails';
import { hasUnsaved } from '../_lib/review-store';

const REFRESH_MS = 3000;
/** A batch ends inside a minute. After that, what isn't sent needs "Send again". */
const MAX_REFRESHES = 20;

/** For admins: which emails to applicants didn't go out. */
export function EmailNotice({
  undelivered: { sending, notSent, unknown },
  isEmailSetUp,
}: {
  undelivered: Undelivered;
  isEmailSetUp: boolean;
}) {
  const router = useRouter();
  const [refreshes, setRefreshes] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Every batch gets its own count.
  const isSending = sending > 0;
  const [wasSending, setWasSending] = useState(isSending);
  if (isSending !== wasSending) {
    setWasSending(isSending);
    if (isSending) setRefreshes(0);
  }

  // Emails go out after a submit or release has answered, so look until they have.
  const isWaiting = isSending && refreshes < MAX_REFRESHES;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => {
      // Not a look, so it doesn't count as one.
      if (hasUnsaved()) return;
      setRefreshes((looks) => looks + 1);
      router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isWaiting, router]);

  const stuck = notSent + (isWaiting ? 0 : sending);
  if (!isWaiting && stuck === 0 && unknown.length === 0 && !message) {
    return null;
  }

  const resend = () => {
    startTransition(async () => {
      setMessage(null);
      try {
        const result = await resendAction();
        setRefreshes(0);
        setMessage(
          !result
            ? 'No cycle is current, so nothing was sent.'
            : result.requeued === 0
              ? 'There was nothing left to send.'
              : `Sending ${count(result.requeued, 'email')} now.`,
        );
      } catch {
        setMessage('That did not work. Check your connection and try again.');
      }
    });
  };

  return (
    <div className="rv-notice mb-5 space-y-2" aria-live="polite">
      {isWaiting ? (
        <p>
          {sending === 1 ? '1 email is' : `${sending} emails are`} on the way.
          This page updates by itself.
        </p>
      ) : null}
      {stuck > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p>
            <strong>
              {stuck === 1
                ? '1 email to an applicant hasn’t gone out.'
                : `${stuck} emails to applicants haven’t gone out.`}
            </strong>{' '}
            These say that an application arrived, or that there is news about
            it. Applicants can still see both when they sign in.
            {isEmailSetUp ? null : ' Email is not set up on this site yet.'}
          </p>
          {isEmailSetUp ? (
            <button
              type="button"
              className="rv-button"
              disabled={isPending}
              onClick={resend}
            >
              {isPending ? 'Sending' : 'Send again'}
            </button>
          ) : null}
        </div>
      ) : null}
      {unknown.length > 0 ? (
        <p>
          {unknown.length === 1
            ? 'We can’t tell if an email to this applicant arrived, so “Send again” leaves it out. Open the applicant to decide: '
            : 'We can’t tell if emails to these applicants arrived, so “Send again” leaves them out. Open each applicant to decide: '}
          {unknown.map(({ id, name }, index) => (
            <span key={id}>
              {index > 0 ? ', ' : null}
              <Link href={`/review/${id}`} className="ap-link">
                {name}
              </Link>
            </span>
          ))}
          .
        </p>
      ) : null}
      {message ? <p>{message}</p> : null}
    </div>
  );
}
