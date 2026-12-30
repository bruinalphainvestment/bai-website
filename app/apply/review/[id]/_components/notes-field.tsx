import { useLayoutEffect, useRef } from 'react';

import { MAX_NOTES } from '@/lib/portal/types';

/**
 * The officer's notes. When they were also changed elsewhere, that version is
 * added under this one, maybe while the officer types, so the caret stays put.
 */
export function NotesField({
  notes,
  isMerged,
  onChange,
  onBlur,
  onDismiss,
}: {
  notes: string;
  /** They hold two versions, and the officer has yet to combine them. */
  isMerged: boolean;
  onChange: (notes: string) => void;
  onBlur: () => void;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<[number, number]>([0, 0]);
  const keepCaret = ({
    currentTarget: { selectionStart, selectionEnd },
  }: React.SyntheticEvent<HTMLTextAreaElement>) => {
    caretRef.current = [selectionStart, selectionEnd];
  };
  useLayoutEffect(() => {
    if (isMerged && document.activeElement === ref.current) {
      ref.current?.setSelectionRange(...caretRef.current);
    }
  }, [isMerged]);

  return (
    <>
      <label htmlFor="review-notes" className="rv-label mt-4">
        Notes
      </label>
      <textarea
        ref={ref}
        id="review-notes"
        className="rv-input"
        maxLength={MAX_NOTES}
        value={notes}
        onChange={(event) => {
          keepCaret(event);
          onChange(event.target.value);
        }}
        onSelect={keepCaret}
        onBlur={onBlur}
      />
      {isMerged ? (
        <div role="alert" className="rv-notice rv-small mt-2">
          <p>
            These notes were also changed in another tab or device. Combine the
            two versions above.
          </p>
          <button
            type="button"
            className="rv-link"
            onClick={() => {
              onDismiss();
              // The button goes away, and would take the focus along.
              ref.current?.focus();
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </>
  );
}
