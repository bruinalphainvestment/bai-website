/**
 * Going from one applicant to another keeps the focus on the link, so the page
 * that opens would not say whose it is. It moves the focus to the name instead,
 * but only then: after a reload the focus stays where the browser puts it.
 */
let shouldFocusName = false;

/** For a link to another applicant, when it is followed. */
export function focusNameOnArrival(): void {
  shouldFocusName = true;
}

/** Whether this page was opened by such a link. True once. */
export function takeNameFocus(): boolean {
  const shouldFocus = shouldFocusName;
  shouldFocusName = false;
  return shouldFocus;
}
