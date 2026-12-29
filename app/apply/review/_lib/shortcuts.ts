/** Inputs that take no typing, so a letter or number pressed on one is a shortcut. */
const NOT_TYPING = ['radio', 'checkbox', 'button', 'submit'];

/**
 * True when a key press is meant for the page: not typed into a field, not part
 * of a browser shortcut, and not behind an open dialog or menu.
 */
export function isShortcut(event: KeyboardEvent): boolean {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.repeat ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  ) {
    return false;
  }
  if (document.querySelector('dialog[open]')) return false;
  const { target } = event;
  if (!(target instanceof HTMLElement)) return true;
  if (target.isContentEditable) return false;
  if (target instanceof HTMLInputElement) {
    return NOT_TYPING.includes(target.type);
  }
  return !target.closest('textarea, select, [role="menu"], [role="listbox"]');
}
