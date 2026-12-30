'use client';

import { useLinkStatus } from 'next/link';

/** Fades what is in a link while its page loads, so a click never feels lost. */
export function LeavingIcon({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? 'opacity-40' : undefined}>{children}</span>;
}
