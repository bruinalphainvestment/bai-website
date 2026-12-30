/**
 * One officer's review as this page has it, and how it meets what another page
 * or device saved. Pure: `review-store.ts` keeps the drafts and sends them.
 */
import type { MyReview } from './load';

export const MAX_NOTES = 10_000;

export type Content = { score: number | null; notes: string };

export type Draft = {
  /** What is on screen. */
  content: Content;
  /** Which parts the server hasn't confirmed. */
  unsaved: { score: boolean; notes: boolean };
  /** The stored review that `content` was written on; null when there was none. */
  base: MyReview | null;
  /** Sent, and not answered yet. It may have been stored all the same. */
  sent: Content[];
  /** Both this page and another one changed the score. This is the other score. */
  otherScore?: number | null;
  /** The notes hold two versions, and the officer hasn't said they saw that. */
  isMerged: boolean;
};

export function draftFrom(review: MyReview | null): Draft {
  return {
    content: { score: review?.score ?? null, notes: review?.notes ?? '' },
    unsaved: { score: false, notes: false },
    base: review,
    sent: [],
    isMerged: false,
  };
}

export function hasChanges({ unsaved }: Draft): boolean {
  return unsaved.score || unsaved.notes;
}

export function mustChooseScore({ otherScore }: Draft): boolean {
  return otherScore !== undefined;
}

/** What a save sends: every change that isn't confirmed, unless it waits for a choice. */
export function changesToSend(draft: Draft): Partial<Content> {
  const { content, unsaved } = draft;
  return {
    ...(unsaved.score && !mustChooseScore(draft)
      ? { score: content.score }
      : {}),
    ...(unsaved.notes ? { notes: content.notes } : {}),
  };
}

export function applyEdit(draft: Draft, patch: Partial<Content>): Draft {
  const next = { ...draft, content: { ...draft.content, ...patch } };
  // Postgres can't hold a NUL, so the server would answer with other notes.
  next.content.notes = next.content.notes.replaceAll('\0', '');
  next.unsaved = {
    score: draft.unsaved.score || 'score' in patch,
    notes: draft.unsaved.notes || 'notes' in patch,
  };
  // Giving a score is the choice.
  if ('score' in patch) delete next.otherScore;
  return next;
}

/** The server trims notes. */
function isSameText(a: string, b: string): boolean {
  return a.trim() === b.trim();
}

/** Whether every line of `part` is in `whole`, in one piece. */
function hasLines(whole: string, part: string): boolean {
  return (
    part.trim() === '' || `\n${whole.trim()}\n`.includes(`\n${part.trim()}\n`)
  );
}

/** The answer to a save: `stored` is what the server has now. */
export function confirmSave(
  draft: Draft,
  sent: Content,
  stored: MyReview,
): Draft {
  // Answers can arrive in another order than the saves they belong to.
  const isLate = draft.base !== null && stored.updatedAt < draft.base.updatedAt;
  const base = isLate && draft.base ? draft.base : stored;
  const { content, unsaved } = draft;
  const isLast = draft.sent.at(-1) === sent;
  return {
    ...draft,
    base,
    unsaved: {
      score:
        unsaved.score &&
        content.score !== base.score &&
        !(isLast && content.score === sent.score && !mustChooseScore(draft)),
      notes:
        unsaved.notes &&
        !isSameText(content.notes, base.notes) &&
        !(isLast && content.notes === sent.notes),
    },
    sent: draft.sent.slice(draft.sent.indexOf(sent) + 1),
  };
}

/**
 * Moves the draft onto a review that was stored somewhere else. What only one
 * side changed is taken from that side. When both changed the notes, both texts
 * stay; when both changed the score, the officer has to choose.
 */
export function rebase(draft: Draft, stored: MyReview): Draft {
  const { content, unsaved, otherScore } = draft;
  // Something this page stored itself without hearing back is not news.
  const known = [draftFrom(draft.base).content, ...draft.sent];
  const next: Draft = {
    content: { ...content },
    unsaved: { ...unsaved },
    base: stored,
    sent: [],
    isMerged: draft.isMerged,
  };

  if (!unsaved.score || content.score === stored.score) {
    next.content.score = stored.score;
    next.unsaved.score = false;
  } else if (
    otherScore !== undefined ||
    !known.some(({ score }) => score === stored.score)
  ) {
    next.otherScore = stored.score;
  }

  if (isSameText(content.notes, stored.notes)) {
    next.unsaved.notes = false;
  } else if (!unsaved.notes) {
    next.content.notes = stored.notes;
  } else if (!known.some(({ notes }) => isSameText(notes, stored.notes))) {
    if (hasLines(stored.notes, content.notes)) {
      next.content.notes = stored.notes;
      next.unsaved.notes = false;
      next.isMerged = true;
    } else if (!hasLines(content.notes, stored.notes)) {
      // The other version goes last, so the text doesn't move under the cursor.
      next.content.notes = `${content.notes}\n\n${stored.notes}`;
      next.isMerged = true;
    }
  }
  return next;
}
