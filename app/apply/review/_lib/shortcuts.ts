/**
 * The applicant's page keeps listening for keys while the next page loads, and
 * a score key pressed then is not meant for it.
 */
let isFollowingLink = false;
let pagePath: string | null = null;

/** True from the moment the officer leaves this page until the next one is up. */
export function isLeaving(): boolean {
  // Back and Forward change the address before the page.
  return isFollowingLink || window.location.pathname !== pagePath;
}

/** Watches every link on the page, whichever part of it the link is in. */
export function watchLeaving(): () => void {
  isFollowingLink = false;
  pagePath = window.location.pathname;
  const onClick = (event: MouseEvent) => {
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[href]')
        : null;
    if (!link || link.target || link.hasAttribute('download')) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    // A link within this page also calls off the one that was loading.
    if (link.origin === window.location.origin) {
      isFollowingLink = link.pathname !== pagePath;
    }
  };
  const onPopState = () => {
    isFollowingLink = false;
  };
  window.addEventListener('click', onClick);
  window.addEventListener('popstate', onPopState);
  return () => {
    window.removeEventListener('click', onClick);
    window.removeEventListener('popstate', onPopState);
  };
}

/** Inputs that take no typing, so a letter or number pressed on one is a shortcut. */
const NOT_TYPING = ['radio', 'checkbox', 'button', 'submit'];

/** Keys that need Shift: `?` nearly everywhere, and `/` on some keyboards. */
const TYPED_WITH_SHIFT = ['?', '/'];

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
    (event.shiftKey && !TYPED_WITH_SHIFT.includes(event.key))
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
