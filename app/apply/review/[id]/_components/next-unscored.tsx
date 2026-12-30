'use client';

import Link from 'next/link';

import { LeavingIcon } from './leaving-icon';
import type { Queue } from './use-queue';

/** The way on after a score. `isShort` is one word on a phone, beside the scores. */
export function NextUnscored({
  ref,
  queue: { href, isDone, onNavigate },
  isShort = false,
}: {
  ref?: React.Ref<HTMLAnchorElement>;
  queue: Queue;
  isShort?: boolean;
}) {
  const [word, rest] = isDone
    ? ['Back', 'to applicants']
    : ['Next', 'unscored'];
  return (
    <Link
      ref={ref}
      href={href}
      prefetch={false}
      aria-keyshortcuts="n"
      className="rv-button rv-button-primary shrink-0"
      onNavigate={onNavigate}
    >
      <LeavingIcon>
        {word}
        <span className={isShort ? 'max-sm:sr-only' : undefined}> {rest}</span>
      </LeavingIcon>
      {isShort ? null : (
        <kbd className="rv-key" aria-hidden>
          n
        </kbd>
      )}
    </Link>
  );
}
