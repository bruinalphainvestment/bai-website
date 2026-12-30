import { describe, expect, it } from 'vitest';

import type { MyReview } from '@/lib/portal/data/review';

import {
  applyEdit,
  changesToSend,
  confirmSave,
  draftFrom,
  hasChanges,
  rebase,
  recordSend,
  type Changes,
  type Draft,
} from './draft';

/** `second` orders the versions. */
const stored = (
  second: number,
  notes: string,
  score: number | null = null,
): MyReview => ({
  score,
  notes,
  updatedAt: new Date(Date.UTC(2027, 0, 1, 0, 0, second)).toISOString(),
});

const edited = (base: MyReview | null, patch: Changes) =>
  applyEdit(draftFrom(base), patch);

/** Sends what is unsaved. Nobody knows yet what came of it. */
function send(draft: Draft): { draft: Draft; changes: Changes } {
  const changes = changesToSend(draft);
  return { draft: recordSend(draft, changes), changes };
}

describe('what is unsaved', () => {
  it('is only what differs from the server, trimmed as the server does', () => {
    const base = stored(1, 'Good', 3);
    expect(changesToSend(draftFrom(base))).toEqual({});
    expect(changesToSend(edited(base, { notes: 'Good \n' }))).toEqual({});
    expect(changesToSend(edited(base, { notes: 'Great' }))).toEqual({
      notes: 'Great',
    });
    expect(changesToSend(edited(base, { score: null }))).toEqual({
      score: null,
    });
  });

  it('includes text put back while another version may have been stored', () => {
    const { draft } = send(edited(stored(1, 'Good'), { notes: 'Bad' }));
    const back = applyEdit(draft, { notes: 'Good' });
    expect(changesToSend(back)).toEqual({ notes: 'Good' });
  });

  it('leaves out what the database can’t hold', () => {
    const draft = edited(null, { notes: 'a\0b\uD83Dc \u{1F600}' });
    expect(draft.content.notes).toBe('abc \u{1F600}');
  });
});

describe('a save that worked', () => {
  it('confirms what was sent, not what was typed since', () => {
    const { draft, changes } = send(edited(null, { notes: 'One' }));
    const typed = applyEdit(draft, { notes: 'One two' });
    const next = confirmSave(typed, changes, stored(1, 'One'));
    expect(changesToSend(next)).toEqual({ notes: 'One two' });
  });

  it('never confirms a score that was held back', () => {
    const conflict = rebase(
      edited(stored(1, '', 1), { score: 5, notes: 'Mine' }),
      stored(2, '', 2),
    );
    const { draft, changes } = send(conflict);
    expect(changes).toEqual({ notes: 'Mine' });

    const kept = applyEdit(draft, { score: 5 });
    const next = confirmSave(kept, changes, stored(3, 'Mine', 2));
    expect(changesToSend(next)).toEqual({ score: 5 });
  });

  it('settles the sends before it, and not the ones after it', () => {
    const first = send(edited(null, { notes: 'One' }));
    const second = send(applyEdit(first.draft, { notes: 'Two' }));
    const early = confirmSave(second.draft, first.changes, stored(1, 'One'));
    expect(hasChanges(early)).toBe(true);
    const late = confirmSave(second.draft, second.changes, stored(2, 'Two'));
    expect(late.sent).toEqual([]);
    expect(hasChanges(late)).toBe(false);
  });

  it('keeps the newest version when answers arrive out of order', () => {
    const first = send(edited(null, { notes: 'One' }));
    const second = send(applyEdit(first.draft, { notes: 'Two' }));
    const done = confirmSave(second.draft, second.changes, stored(2, 'Two'));
    const next = confirmSave(done, first.changes, stored(1, 'One'));
    expect(next.base).toEqual(stored(2, 'Two'));
    expect(hasChanges(next)).toBe(false);
  });
});

describe('meeting another page’s version', () => {
  it('takes from each side what only that side changed', () => {
    const base = stored(1, 'Base', 1);
    const notes = rebase(edited(base, { notes: 'Mine' }), stored(2, 'Base', 4));
    expect(notes).toMatchObject({
      content: { score: 4, notes: 'Mine' },
      isScoreOpen: false,
      isMerged: false,
    });
    const score = rebase(edited(base, { score: 5 }), stored(2, 'Theirs', 1));
    expect(score).toMatchObject({
      content: { score: 5, notes: 'Theirs' },
      isScoreOpen: false,
      isMerged: false,
    });
  });

  it('keeps both notes, and asks about the score, when both changed both', () => {
    const next = rebase(
      edited(stored(1, 'Base', 1), { score: 5, notes: 'Mine' }),
      stored(2, 'Theirs', 2),
    );
    expect(next.content).toEqual({ score: 5, notes: 'Mine\n\nTheirs' });
    expect(next).toMatchObject({ isScoreOpen: true, isMerged: true });
    expect(changesToSend(next)).toEqual({ notes: 'Mine\n\nTheirs' });
  });

  it('has nothing to ask when both pages did the same', () => {
    const next = rebase(
      edited(null, { score: 5, notes: 'Same' }),
      stored(1, 'Same', 5),
    );
    expect(next).toMatchObject({ isScoreOpen: false, isMerged: false });
    expect(hasChanges(next)).toBe(false);
  });

  it.each([
    ['Good fit', 'Good', false],
    ['Good', 'Good fit', true],
    ['One\nTwo\nThree', 'Two', false],
    ['Two', 'One\nTwo\nThree', true],
  ])('keeps the longer of %j and %j', (here, there, isMerged) => {
    const next = rebase(edited(null, { notes: here }), stored(1, there));
    const longer = here.length > there.length ? here : there;
    expect(next.content.notes).toBe(longer);
    expect(next.isMerged).toBe(isMerged);
  });

  it('keeps both when one only contains the other’s letters', () => {
    const next = rebase(edited(null, { notes: 'a fit' }), stored(1, 'fit'));
    expect(next.content.notes).toBe('a fit\n\nfit');
  });

  it('does not bring back deleted text that it stored itself', () => {
    let draft = edited(stored(1, 'Base'), { notes: 'Base and more' });
    draft = send(draft).draft;
    // Many attempts later, some repeated, the text is gone again.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      draft = send(applyEdit(draft, { notes: `Try ${attempt % 6}` })).draft;
    }
    expect(draft.sent).toHaveLength(7);
    draft = send(applyEdit(draft, { notes: 'Final' })).draft;

    draft = rebase(draft, stored(2, 'Base and more'));
    expect(draft).toMatchObject({
      content: { notes: 'Final' },
      isMerged: false,
    });
    // And once more, when a later attempt turns out to be stored too.
    draft = rebase(draft, stored(3, 'Try 3'));
    expect(draft).toMatchObject({
      content: { notes: 'Final' },
      isMerged: false,
    });
    expect(changesToSend(draft)).toEqual({ notes: 'Final' });
  });

  it('forgets its sends once another page has saved', () => {
    const { draft } = send(edited(stored(1, 'Base'), { notes: 'Mine' }));
    expect(rebase(draft, stored(2, 'Theirs')).sent).toEqual([]);
  });
});
