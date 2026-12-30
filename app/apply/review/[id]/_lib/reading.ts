/**
 * Where each answer goes on an applicant's page: in the bar, on the contact
 * line, or in the answers. Every question ends up in one of them, so an officer
 * never misses something the applicant wrote.
 */
import type { FileInfo } from '@/lib/portal/data/shared';
import { isEmpty } from '@/lib/portal/form/answers';
import { factsOf } from '@/lib/portal/form/facts';
import { parseWebUrl } from '@/lib/portal/form/web-url';
import type { Answers, FormSection, Question } from '@/lib/portal/types';

/** The bar may cut off a longer name, so that is in the answers as well. */
const MAX_BAR_NAME = 30;
/**
 * What the name and the facts have together in the bar at 64rem, counted in
 * letters of the facts, and enough for capitals. The name is set larger: one of
 * its letters takes this many of those.
 */
const MAX_BAR = 72;
const NAME_LETTER = 1.6;

export type Contact = {
  question: Question;
  /** The question, unless the answer makes it obvious, as a file's name does. */
  label: string | null;
};

export type Block =
  | { type: 'short'; questions: Question[] }
  | { type: 'long'; question: Question };

export type Reading = {
  /** "Junior, Economics" */
  facts: string;
  /** Whether a wide screen has room for the facts in the bar, beside the name. */
  isInBar: boolean;
  /** Links, phone numbers and files. */
  contacts: Contact[];
  /** Without the sections that have nothing left to show. */
  sections: { key: string; title: string; blocks: Block[] }[];
  unanswered: Question[];
};

const isSame = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** An address at LinkedIn needs no "LinkedIn profile" before it. */
function isLinkedIn(value: string): boolean {
  const url = parseWebUrl(value);
  return url !== null && /(^|\.)linkedin\.com$/.test(new URL(url).hostname);
}

export function arrangeAnswers({
  name,
  email,
  form,
  currentForm,
  answers,
  files,
}: {
  /** As on the applicant's account, which the page shows on top. */
  name: string;
  email: string;
  form: FormSection[];
  /**
   * The cycle's questions as they are now, whose marks the list uses too. Null
   * when the cycle is gone: then the marks are those of the submitted form.
   */
  currentForm: FormSection[] | null;
  answers: Answers;
  files: Record<string, FileInfo>;
}): Reading {
  const questions = form.flatMap((section) => section.questions);
  const facts = factsOf(currentForm ?? form, answers);
  const factsText = facts.map(({ value }) => value).join(', ');
  const factKeys = new Set(facts.map(({ key }) => key));

  const isContact = ({ key, type }: Question) => {
    const value = answers[key];
    if (typeof value !== 'string') return false;
    switch (type) {
      case 'url':
        return parseWebUrl(value) !== null;
      case 'phone':
        return value !== '';
      case 'file':
        return files[value] !== undefined;
      default:
        return false;
    }
  };
  const contacts = questions.filter(isContact);

  const labelOf = ({ key, type, label }: Question): string | null => {
    const isAlone =
      contacts.filter((other) => other.type === type).length === 1;
    const isObvious = type === 'file' || isLinkedIn(String(answers[key]));
    return isAlone && isObvious ? null : label;
  };

  const nameKey =
    name.length <= MAX_BAR_NAME
      ? questions.find(({ key, type }) => {
          const value = answers[key];
          return (
            type === 'shortText' &&
            typeof value === 'string' &&
            isSame(value, name)
          );
        })?.key
      : undefined;
  const isOnTop = (question: Question) => {
    const { key, type } = question;
    const value = answers[key];
    return (
      key === nameKey ||
      factKeys.has(key) ||
      isContact(question) ||
      (type === 'email' && typeof value === 'string' && isSame(value, email))
    );
  };
  // A box left empty is an answer: the applicant didn't agree to it.
  const isUnanswered = ({ key, type }: Question) =>
    type !== 'confirm' && isEmpty(answers[key]);

  return {
    facts: factsText,
    isInBar: name.length * NAME_LETTER + factsText.length <= MAX_BAR,
    contacts: contacts.map((question) => ({
      question,
      label: labelOf(question),
    })),
    sections: form
      .map(({ key, title, questions: inSection }) => ({
        key,
        title,
        blocks: toBlocks(
          inSection.filter(
            (question) => !isUnanswered(question) && !isOnTop(question),
          ),
        ),
      }))
      .filter(({ blocks }) => blocks.length > 0),
    unanswered: questions.filter(isUnanswered),
  };
}

/** In the order of the form, with neighboring short answers in one list. */
function toBlocks(questions: Question[]): Block[] {
  const blocks: Block[] = [];
  for (const question of questions) {
    const last = blocks.at(-1);
    if (question.type === 'longText') blocks.push({ type: 'long', question });
    else if (last?.type === 'short') last.questions.push(question);
    else blocks.push({ type: 'short', questions: [question] });
  }
  return blocks;
}
