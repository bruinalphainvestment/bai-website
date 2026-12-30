'use client';

import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { useEffect, useRef } from 'react';

import { queryToHash } from '../../_lib/list';
import { freezeOrder, getOrder } from '../../_lib/list-order';
import { readSearchText } from '../../_lib/search-text';
import { isShortcut } from '../../_lib/shortcuts';
import { ShortcutsHelp } from './shortcuts-help';
import { useListOrder, type ListPlace } from './use-list-order';

/** Letters of a name that fit in two lines on the smallest phone. */
const TWO_LINES = 24;

let shouldFocusName = false;

/** For a link to another applicant, so the page it opens can say whose it is. */
export function focusNameOnArrival(): void {
  shouldFocusName = true;
}

/** The name, the way back, and the neighbors in the list the officer came from. */
export function ApplicantBar({
  name,
  facts,
  place,
}: {
  name: string;
  /** "Junior, Economics". Empty when there are none, or no room for them. */
  facts: string;
  place: ListPlace;
}) {
  const { id, order, filters, round } = place;
  const { ids, search } = useListOrder(place);
  const index = ids.indexOf(id);
  const nameRef = useRef<HTMLHeadingElement>(null);
  const previousRef = useRef<HTMLAnchorElement>(null);
  const nextRef = useRef<HTMLAnchorElement>(null);

  // Opened by its address: from here on, the order and the round are these.
  useEffect(() => {
    // Not `ids` and `search`, which know nothing yet right after a reload.
    const current = filters + queryToHash(readSearchText());
    if (order.length > 0 && !getOrder(current, id)) {
      freezeOrder({ search: current, ids: order, round });
    }
  }, [id, order, filters, round]);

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
    <div className="rv-bar" data-long={name.length > TWO_LINES || undefined}>
      <Link
        href={`/review${search}`}
        aria-label="All applicants"
        title="All applicants"
        className="ap-icon-button -ml-2.5"
      >
        <LeavingIcon>
          <ArrowLeft size={20} aria-hidden />
        </LeavingIcon>
      </Link>
      <div className="rv-bar-title">
        <h1 ref={nameRef} tabIndex={-1} className="ap-display rv-bar-name">
          {name}
        </h1>
        {/* On a narrower screen, the contact line starts with them. */}
        {facts ? <p className="rv-bar-facts ap-muted">{facts}</p> : null}
      </div>
      {index >= 0 ? (
        <nav
          aria-label="Applicants in this list"
          className="flex shrink-0 items-center gap-1.5"
        >
          <span className="rv-small ap-muted mr-1.5 tabular-nums max-sm:sr-only">
            {index + 1} of {ids.length}
          </span>
          <Neighbor
            ref={previousRef}
            id={ids[index - 1]}
            search={search}
            label="Previous applicant"
            shortcut="k"
          >
            <ChevronLeft size={18} aria-hidden />
          </Neighbor>
          <Neighbor
            ref={nextRef}
            id={ids[index + 1]}
            search={search}
            label="Next applicant"
            shortcut="j"
          >
            <ChevronRight size={18} aria-hidden />
          </Neighbor>
        </nav>
      ) : null}
      <ShortcutsHelp />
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
  /** Undefined at either end of the list. */
  id: string | undefined;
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
      onNavigate={focusNameOnArrival}
    >
      <LeavingIcon>{children}</LeavingIcon>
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

/** Fades what is in a link while its page loads, so a click never feels lost. */
export function LeavingIcon({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? 'opacity-40' : undefined}>{children}</span>;
}
