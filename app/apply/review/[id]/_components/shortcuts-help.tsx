'use client';

import { Keyboard } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { isShortcut } from '../../_lib/shortcuts';

const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ['1', '5'], action: 'Score' },
  { keys: ['n'], action: 'Next unscored applicant' },
  { keys: ['j'], action: 'Next applicant' },
  { keys: ['k'], action: 'Previous applicant' },
  { keys: ['?'], action: 'Keyboard shortcuts' },
];

/** The keys of an applicant's page. Each has a button that does the same. */
export function ShortcutsHelp() {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '?' || !isShortcut(event)) return;
      event.preventDefault();
      dialogRef.current?.showModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        aria-label="Keyboard shortcuts"
        aria-keyshortcuts="?"
        title="Keyboard shortcuts (?)"
        className="ap-icon-button -mr-2.5 max-md:hidden"
        onClick={() => dialogRef.current?.showModal()}
      >
        <Keyboard size={20} aria-hidden />
      </button>
      <dialog
        ref={dialogRef}
        className="rv-dialog rv-shortcuts"
        aria-labelledby="shortcuts-title"
      >
        <h2 id="shortcuts-title" className="ap-display rv-heading">
          Keyboard shortcuts
        </h2>
        <dl>
          {SHORTCUTS.map(({ keys, action }) => (
            <div key={action}>
              <dt>{action}</dt>
              <dd>
                {keys.map((key, index) => (
                  <span key={key}>
                    {index > 0 ? ' to ' : null}
                    <kbd className="rv-key">{key}</kbd>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <form method="dialog" className="mt-5 text-right">
          <button type="submit" className="rv-button">
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
