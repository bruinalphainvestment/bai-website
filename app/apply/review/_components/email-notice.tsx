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
        // The page says itself when emails are being sent.
        if (!result) setMessage('No application cycle is current.');
        else if (result.requeued === 0) setMessage('No emails to send.');
      } catch {
        setMessage(
          'The emails couldn’t be sent. Check your connection and try again.',
        );
      }
    });
  };

  return (
    <div className="rv-small mb-4" aria-live="polite">
      {isWaiting ? <p>Sending {count(sending, 'email')}.</p> : null}
      {stuck > 0 ? (
        isEmailSetUp ? (
          <p className="flex flex-wrap items-center gap-x-3">
            {count(stuck, 'email')} not sent.
            <button
              type="button"
              className="rv-link"
              disabled={isPending}
              onClick={resend}
            >
              {isPending ? 'Sending' : 'Send again'}
            </button>
          </p>
        ) : (
          <p className="ap-muted">
            Email is not set up. {count(stuck, 'email')} not sent.
          </p>
        )
      ) : null}
      {unknown.length > 0 ? (
        <p>
          Delivery not confirmed:{' '}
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
