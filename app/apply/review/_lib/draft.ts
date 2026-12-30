/**
 * One officer's review as this page has it, and how it meets what another page
 * or device saved. Pure: `review-store.ts` keeps the drafts and sends them.
 *
 * Nothing here says "saved" by itself. A part is saved when it is what the
 * server had last, and nothing with an unknown fate could have changed that.
 */
import type { MyReview } from './load';

export const MAX_NOTES = 10_000;

export type Content = { score: number | null; notes: string };
export type Changes = Partial<Content>;

export type Draft = {
  /** What is on screen. */
  content: Content;
  /** The newest stored review this page knows of; null when there is none. */
  base: MyReview | null;
  /**
   * What was sent, oldest first, and may or may not have been stored: the
   * answer is still on its way, or was lost.
   */
  sent: Changes[];
  /** Another page changed the score too, to `base.score`. The officer chooses. */
  isScoreOpen: boolean;
  /** The notes hold two versions, and the officer hasn't said they saw that. */
  isMerged: boolean;
};

/** Enough for a long time offline: every pause in typing sends another version. */
const MAX_SENT = 50;

const EMPTY: Content = { score: null, notes: '' };

export function draftFrom(review: MyReview | null): Draft {
  const { score, notes } = review ?? EMPTY;
  return {
    content: { score, notes },
    base: review,
    sent: [],
    isScoreOpen: false,
    isMerged: false,
  };
}

type Part = keyof Content;

/** The server trims notes. */
function isSame(a: Content[Part], b: Content[Part]): boolean {
  return typeof a === 'string' && typeof b === 'string'
    ? a.trim() === b.trim()
    : a === b;
}

/** Every value of one part whose fate is unknown. */
function sentValues({ sent }: Draft, part: Part): Content[Part][] {
  return sent.flatMap(({ [part]: value }) =>
    value === undefined ? [] : [value],
  );
}

function isUnsaved(draft: Draft, part: Part): boolean {
  const possible = [(draft.base ?? EMPTY)[part], ...sentValues(draft, part)];
  return possible.some((value) => !isSame(value, draft.content[part]));
}

export function hasChanges(draft: Draft): boolean {
  return isUnsaved(draft, 'score') || isUnsaved(draft, 'notes');
}

/** What a save sends: every unsaved part, unless it waits for a choice. */
export function changesToSend(draft: Draft): Changes {
  const { content, isScoreOpen } = draft;
  return {
    ...(isUnsaved(draft, 'score') && !isScoreOpen
      ? { score: content.score }
      : {}),
    ...(isUnsaved(draft, 'notes') ? { notes: content.notes } : {}),
  };
}

export function isSameChange(a: Changes, b: Changes): boolean {
  return a.score === b.score && a.notes === b.notes;
}

export function applyEdit(draft: Draft, patch: Changes): Draft {
  const content = { ...draft.content, ...patch };
  // The database can't hold a NUL or half an emoji, so it would never match.
  content.notes = content.notes.replaceAll('\0', '').replace(/\p{Cs}/gu, '');
  return {
    ...draft,
    content,
    // Giving a score is the choice.
    isScoreOpen: draft.isScoreOpen && !('score' in patch),
  };
}

export function recordSend(draft: Draft, changes: Changes): Draft {
  const others = draft.sent.filter((sent) => !isSameChange(sent, changes));
  return { ...draft, sent: [...others, changes].slice(-MAX_SENT) };
}

/**
 * The answer to a save that worked: `stored` is what the server has now. The
 * sends before it are settled too, because the server ignores one that arrives
 * after a later one.
 */
export function confirmSave(
  draft: Draft,
  changes: Changes,
  stored: MyReview,
): Draft {
  // Answers can arrive in another order than the saves they belong to.
  const isLate = draft.base !== null && stored.updatedAt < draft.base.updatedAt;
  const next: Draft = {
    ...draft,
    base: isLate ? draft.base : stored,
    sent: draft.sent.slice(draft.sent.indexOf(changes) + 1),
  };
  return { ...next, isScoreOpen: next.isScoreOpen && isUnsaved(next, 'score') };
}

/** Whether every line of `part` is in `whole`, in one piece. */
function hasLines(whole: string, part: string): boolean {
  return `\n${whole}\n`.includes(`\n${part}\n`);
}

/** Whether `whole` has all of `part`, so that keeping `whole` loses nothing. */
function covers(whole: string, part: string): boolean {
  const [long, short] = [whole.trim(), part.trim()];
  return short === '' || long.startsWith(short) || hasLines(long, short);
}

/**
 * Moves the draft onto a review that was stored somewhere else. What only one
 * side changed is taken from that side. When both changed the notes, both texts
 * stay; when both changed the score, the officer has to choose.
 */
export function rebase(draft: Draft, stored: MyReview): Draft {
  const { content, base } = draft;
  // Something this tab stored before a reload, without hearing back, isn't news.
  const isNews = (part: Part) =>
    ![(base ?? EMPTY)[part], ...sentValues(draft, part)].some((value) =>
      isSame(value, stored[part]),
    );
  const next: Draft = {
    ...draft,
    content: { ...content },
    base: stored,
    // After someone else's save the server refuses all of these. After our own
    // it can still take the ones that are on their way.
    sent: isNews('score') || isNews('notes') ? [] : draft.sent,
  };

  if (!isUnsaved(draft, 'score')) next.content.score = stored.score;
  else if (isNews('score')) next.isScoreOpen = true;
  next.isScoreOpen &&= next.content.score !== stored.score;

  if (isSame(content.notes, stored.notes)) return next;
  if (!isUnsaved(draft, 'notes')) {
    next.content.notes = stored.notes;
  } else if (isNews('notes') && !covers(content.notes, stored.notes)) {
    // The other version goes last, so the text doesn't move under the cursor.
    next.content.notes = covers(stored.notes, content.notes)
      ? stored.notes
      : `${content.notes}\n\n${stored.notes}`;
    next.isMerged = true;
  }
  return next;
}
