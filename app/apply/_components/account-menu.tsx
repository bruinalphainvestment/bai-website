'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { saveBackupsOnSignOut } from './form-backups';
import { Link } from './link';
import { saveReviewsOnSignOut } from './officer-drafts';
import { signOut } from './sign-out';

type MenuLink = { href: string; label: string; isActive: boolean };

export function AccountMenu({
  userId,
  isOfficer,
  name,
  email,
  image,
  links,
}: {
  userId: string;
  isOfficer: boolean;
  name: string;
  email: string;
  image: string | null;
  /** Shown here only on small screens, where the bar has no room for them. */
  links: MenuLink[];
}) {
  const [open, setOpen] = useState(false);
  const [signOutState, setSignOutState] = useState<
    'idle' | 'busy' | 'unsaved' | 'failed'
  >('idle');
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => saveBackupsOnSignOut(userId), [userId]);
  useEffect(
    () => (isOfficer ? saveReviewsOnSignOut(userId) : undefined),
    [userId, isOfficer],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  async function handleSignOut() {
    if (signOutState === 'busy') return;
    const force = signOutState === 'unsaved';
    setSignOutState('busy');
    setSignOutState(await signOut({ force }));
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !event.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="ap-avatar-button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Account menu for ${name}`}
        onClick={() => {
          setOpen((value) => !value);
          // It may all be saved by now, so ask again.
          if (signOutState === 'unsaved') setSignOutState('idle');
        }}
      >
        <Avatar name={name} image={image} />
      </button>

      <div id={panelId} hidden={!open} className="ap-menu">
        <p className="ap-menu-person">
          <span className="block font-semibold break-words">{name}</span>
          {email === name ? null : (
            <span className="ap-muted block text-sm break-all">{email}</span>
          )}
        </p>
        <ul className="border-b border-[var(--ap-hairline)] py-2 md:hidden">
          {links.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="ap-menu-item"
                aria-current={link.isActive ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="py-2">
          <div role="alert">
            {signOutState === 'failed' ? (
              <p className="ap-error-text px-5 pt-1 pb-2 text-sm">
                Sign out didn’t work. Check your connection and try again.
              </p>
            ) : signOutState === 'unsaved' ? (
              <p className="px-5 pt-1 pb-2 text-sm">
                Some of your changes aren’t saved. If you sign out now, you’ll
                lose them.
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="ap-menu-item"
            // Not `disabled`, which would drop the focus just before a warning.
            aria-disabled={signOutState === 'busy'}
            onClick={handleSignOut}
          >
            {signOutState === 'busy'
              ? 'Signing out'
              : signOutState === 'unsaved'
                ? 'Sign out anyway'
                : 'Sign out'}
          </button>
          {signOutState === 'unsaved' ? (
            <button
              type="button"
              className="ap-menu-item"
              onClick={() => {
                setSignOutState('idle');
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              Stay signed in
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Avatar({ name, image }: { name: string; image: string | null }) {
  const [broken, setBroken] = useState(false);
  if (image && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={image}
        alt=""
        width={36}
        height={36}
        referrerPolicy="no-referrer"
        className="h-9 w-9 rounded-full object-cover"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span aria-hidden="true" className="ap-avatar-initial">
      {[...name.trim()][0]?.toUpperCase() ?? '?'}
    </span>
  );
}
