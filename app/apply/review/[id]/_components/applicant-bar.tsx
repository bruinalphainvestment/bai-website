'use client';

import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { useEffect, useRef } from 'react';

import type { Position } from '../../_lib/list';
import { isShortcut } from '../../_lib/shortcuts';

/** Set by Previous and Next, so the page they open can say whose it is. */
let shouldFocusName = false;

/** The name, the way back, and the neighbors in the list the officer came from. */
export function ApplicantBar({
  name,
  position,
  search,
}: {
  name: string;
  /** Null when the applicant isn't in the current cycle. */
  position: Position | null;
  /** The list's filters, as a query string. */
  search: string;
}) {
  const nameRef = useRef<HTMLHeadingElement>(null);
  const previousRef = useRef<HTMLAnchorElement>(null);
  const nextRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!shouldFocusName) return;
    shouldFocusName = false;
    nameRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const link = { j: nextRef, k: previousRef }[event.key];
      if (!link || !isShortcut(event)) return;
      event.preventDefault();
      link.current?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="rv-bar">
      <Link
        href={`/review${search}`}
        aria-label="All applicants"
        title="All applicants"
        className="ap-icon-button -ml-2.5"
      >
        <ArrowLeft size={20} aria-hidden />
      </Link>
      <h1
        ref={nameRef}
        tabIndex={-1}
        className="ap-display rv-bar-name min-w-0 flex-1"
      >
        {name}
      </h1>
      {position ? (
        <nav
          aria-label="Applicants in this list"
          className="flex shrink-0 items-center gap-1.5"
        >
          <span className="rv-small ap-muted mr-1.5 tabular-nums max-sm:sr-only">
            {position.index} of {position.total}
          </span>
          <Neighbor
            ref={previousRef}
            id={position.previous}
            search={search}
            label="Previous applicant"
            shortcut="k"
          >
            <ChevronLeft size={18} aria-hidden />
          </Neighbor>
          <Neighbor
            ref={nextRef}
            id={position.next}
            search={search}
            label="Next applicant"
            shortcut="j"
          >
            <ChevronRight size={18} aria-hidden />
          </Neighbor>
        </nav>
      ) : null}
    </div>
  );
}

function Neighbor({
  ref,
  id,
  search,
  label,
  shortcut,
  children,
}: {
  ref: React.Ref<HTMLAnchorElement>;
  id: string | null;
  search: string;
  label: string;
  shortcut: string;
  children: React.ReactNode;
}) {
  const className = 'rv-button aspect-square !p-0 min-w-[var(--rv-control)]';
  return id ? (
    <Link
      ref={ref}
      href={`/review/${id}${search}`}
      prefetch={false}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      title={`${label} (${shortcut})`}
      className={className}
      onNavigate={() => {
        shouldFocusName = true;
      }}
    >
      <Dimmed>{children}</Dimmed>
    </Link>
  ) : (
    <span
      className={className}
      aria-disabled="true"
      aria-label={label}
      role="link"
    >
      {children}
    </span>
  );
}

/** Fades the arrow while its page loads, so a click never feels lost. */
function Dimmed({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? 'opacity-40' : undefined}>{children}</span>;
}
