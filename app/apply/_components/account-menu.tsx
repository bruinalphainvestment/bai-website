'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { signOut } from '@/lib/portal/auth-client';

import { Link } from './link';

type MenuLink = { href: string; label: string; isActive: boolean };

export function AccountMenu({
  name,
  email,
  image,
  links,
}: {
  name: string;
  email: string;
  image: string | null;
  /** Shown here only on small screens, where the bar has no room for them. */
  links: MenuLink[];
}) {
  const [open, setOpen] = useState(false);
  const [signOutState, setSignOutState] = useState<'idle' | 'busy' | 'failed'>(
    'idle',
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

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
    setSignOutState('busy');
    try {
      await signOut();
    } catch {
      setSignOutState('failed');
    }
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
        onClick={() => setOpen((value) => !value)}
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
          <button
            type="button"
            className="ap-menu-item"
            disabled={signOutState === 'busy'}
            onClick={handleSignOut}
          >
            {signOutState === 'busy' ? 'Signing out' : 'Sign out'}
          </button>
          {signOutState === 'failed' ? (
            <p role="alert" className="ap-error-text px-5 pb-2 text-sm">
              Sign out didn’t work. Check your connection and try again.
            </p>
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
