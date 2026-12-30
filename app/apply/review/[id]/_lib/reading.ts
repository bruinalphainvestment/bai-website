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

/** The bar cuts off what is longer, so that is in the answers as well. */
const MAX_BAR_NAME = 30;
const MAX_BAR_FACTS = 50;

export type Contact = {
  question: Question;
  /** Only when the page has several of a kind and must tell them apart. */
  label: string | null;
};

export type Block =
  | { type: 'short'; questions: Question[] }
  | { type: 'long'; question: Question };

export type Reading = {
  /** "Junior, Economics" */
  facts: string;
  /** Links, phone numbers and files. */
  contacts: Contact[];
  /** Without the sections that have nothing left to show. */
  sections: { key: string; title: string; blocks: Block[] }[];
  unanswered: Question[];
};

const isSame = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** "Junior" says what it is about. "Yes", "8" and "3.9" need their question. */
function speaksForItself({ type }: Question, value: string): boolean {
  return (
    ['shortText', 'singleChoice', 'dropdown', 'multiChoice'].includes(type) &&
    !/^(yes|no|[\d.,]+)$/i.test(value.trim())
  );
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
  /** For the marks on questions, when the submitted form is older than those. */
  currentForm: FormSection[];
  answers: Answers;
  files: Record<string, FileInfo>;
}): Reading {
  const questions = form.flatMap((section) => section.questions);
  const isMarked = questions.some(({ showInList }) => showInList);
  const facts = factsOf(isMarked ? form : currentForm, answers);
  const factsText = facts.map(({ value }) => value).join(', ');
  const factValues = new Map(
    factsText.length <= MAX_BAR_FACTS
      ? facts.map(({ key, value }) => [key, value])
      : [],
  );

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
    const fact = factValues.get(key);
    return (
      key === nameKey ||
      isContact(question) ||
      (type === 'email' && typeof value === 'string' && isSame(value, email)) ||
      (fact !== undefined && speaksForItself(question, fact))
    );
  };
  // A box left empty is an answer: the applicant didn't agree to it.
  const isUnanswered = ({ key, type }: Question) =>
    type !== 'confirm' && isEmpty(answers[key]);

  return {
    facts: factsText,
    contacts: contacts.map((question) => ({
      question,
      label:
        contacts.filter(({ type }) => type === question.type).length > 1
          ? question.label
          : null,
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
