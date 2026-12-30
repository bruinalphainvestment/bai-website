import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { isShortcut } from './shortcuts';

/** As much of an element as `isShortcut` looks at. */
class FakeElement {
  isContentEditable = false;
  closest = () => null;
}
class FakeInput extends FakeElement {
  constructor(readonly type: string) {
    super();
  }
}
let isDialogOpen = false;

beforeEach(() => {
  isDialogOpen = false;
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('HTMLInputElement', FakeInput);
  vi.stubGlobal('document', {
    querySelector: () => (isDialogOpen ? {} : null),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const press = (key: string, rest: object = {}) =>
  isShortcut({ key, target: new FakeElement(), ...rest } as never);

it('takes a plain key, and Shift only for a key that needs it', () => {
  expect(press('j')).toBe(true);
  expect(press('/')).toBe(true);
  expect(press('?', { shiftKey: true })).toBe(true);
  expect(press('/', { shiftKey: true })).toBe(true);
  expect(press('J', { shiftKey: true })).toBe(false);
  expect(press('?', { shiftKey: true, metaKey: true })).toBe(false);
});

it('leaves typing and open dialogs alone', () => {
  const shift = { shiftKey: true };
  expect(press('?', { ...shift, target: new FakeInput('search') })).toBe(false);
  expect(press('?', { ...shift, target: new FakeInput('checkbox') })).toBe(
    true,
  );
  isDialogOpen = true;
  expect(press('?', shift)).toBe(false);
});
