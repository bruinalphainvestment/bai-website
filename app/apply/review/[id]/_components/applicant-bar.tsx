'use client';

import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { useEffect, useRef, useSyncExternalStore } from 'react';

import { queryToHash } from '../../_lib/list';
import { freezeOrder, getOrder, subscribeToOrder } from '../../_lib/list-order';
import { readSearchText, useSearchText } from '../../_lib/search-text';
import { isShortcut } from '../../_lib/shortcuts';

/** Set by Previous and Next, so the page they open can say whose it is. */
let shouldFocusName = false;

/** The name, the way back, and the neighbors in the list the officer came from. */
export function ApplicantBar({
  id,
  name,
  order,
  filters,
}: {
  id: string;
  name: string;
  /**
   * The list as it is now, whatever name was searched for: the server doesn't
   * know. Empty when the applicant isn't in the current cycle.
   */
  order: string[];
  /** The list's filters, as a query string. */
  filters: string;
}) {
  const search = filters + queryToHash(useSearchText());
  const nameRef = useRef<HTMLHeadingElement>(null);
  const previousRef = useRef<HTMLAnchorElement>(null);
  const nextRef = useRef<HTMLAnchorElement>(null);

  const frozen = useSyncExternalStore(
    subscribeToOrder,
    () => getOrder(search, id),
    () => null,
  );
  const ids = frozen ?? order;
  const index = ids.indexOf(id);

  // Opened by its address: from here on, the order is the one it has now.
  useEffect(() => {
    // Not `frozen` and `search`, which know nothing yet right after a reload.
    const current = filters + queryToHash(readSearchText());
    if (order.length > 0 && !getOrder(current, id)) {
      freezeOrder({ search: current, ids: order });
    }
  }, [id, order, filters]);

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
        <LeavingIcon>
          <ArrowLeft size={20} aria-hidden />
        </LeavingIcon>
      </Link>
      <h1
        ref={nameRef}
        tabIndex={-1}
        className="ap-display rv-bar-name min-w-0 flex-1"
      >
        {name}
      </h1>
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
      onNavigate={() => {
        shouldFocusName = true;
      }}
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

/** Fades the arrow while its page loads, so a click never feels lost. */
function LeavingIcon({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? 'opacity-40' : undefined}>{children}</span>;
}
