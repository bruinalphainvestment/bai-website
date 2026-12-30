'use client';

import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { useShortcuts } from '../../_components/use-shortcuts';
import { queryToHash } from '../../_lib/address';
import { freezeOrder, getOrder } from '../../_lib/list-order';
import { readSearchText } from '../../_lib/search-text';
import { focusNameOnArrival, takeNameFocus } from '../_lib/arrival';
import { LeavingIcon } from './leaving-icon';
import { ShortcutsHelp } from './shortcuts-help';
import { useListOrder, type ListPlace } from './use-list-order';

/** Letters of a name that fit in two lines on the smallest phone. */
const TWO_LINES = 24;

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

  // However the officer came here, the queue is in the round this page opened on.
  // The first one, as moving the applicant changes `round`.
  const [arrivalRound] = useState(round);
  useEffect(() => {
    // Not `ids` and `search`, which know nothing yet right after a reload.
    const current = filters + queryToHash(readSearchText());
    const known = getOrder(current, id)?.ids ?? order;
    if (known.length > 0) {
      freezeOrder({ search: current, ids: known, round: arrivalRound });
    }
  }, [id, order, filters, arrivalRound]);

  useEffect(() => {
    if (takeNameFocus()) nameRef.current?.focus({ preventScroll: true });
  }, []);

  useShortcuts({
    j: () => nextRef.current?.click(),
    k: () => previousRef.current?.click(),
  });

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
