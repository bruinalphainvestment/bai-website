import { useId } from 'react';

/** Asks before a change that is hard to take back. The caller opens and closes it. */
export function ConfirmDialog({
  ref,
  title,
  action,
  isPending = false,
  isDisabled = false,
  onConfirm,
  children,
}: {
  ref: React.RefObject<HTMLDialogElement | null>;
  title: React.ReactNode;
  /** What the button says. */
  action: string;
  /** The change is running, so it is too late to cancel. */
  isPending?: boolean;
  isDisabled?: boolean;
  onConfirm: () => void;
  children: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      className="rv-dialog"
      aria-labelledby={titleId}
      // Escape would hide a change that is already running.
      onCancel={(event) => isPending && event.preventDefault()}
    >
      <h2 id={titleId} className="ap-display rv-heading">
        {title}
      </h2>
      {children}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="rv-button"
          disabled={isPending}
          onClick={() => ref.current?.close()}
        >
          Cancel
        </button>
        <button
          type="button"
          className="rv-button rv-button-primary"
          disabled={isPending || isDisabled}
          onClick={onConfirm}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
