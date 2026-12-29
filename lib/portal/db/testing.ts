/** Shared by the portal's tests. Never imported by the app. */
import { randomUUID } from 'node:crypto';

import type { FileStore } from '../files/store';
import type {
  Cycle,
  FormSection,
  OfficerRole,
  Question,
  Stage,
  StageCopy,
  Viewer,
} from '../types';
import { STAGES } from '../types';
import { openPglite, setDbForTests, type Db } from '.';
import { user } from './schema';

/** A new database in memory, used by everything that calls getDb(). */
export async function useTestDb(): Promise<Db> {
  const db = await openPglite('memory://');
  setDbForTests(db);
  return db;
}

export async function makeViewer(
  db: Db,
  officer: OfficerRole | null = null,
  name = 'Test Person',
): Promise<Viewer> {
  const userId = randomUUID();
  const email = `${userId}@example.com`;
  await db
    .insert(user)
    .values({ id: userId, name, email, emailVerified: true });
  return { userId, email, name, image: null, officer };
}

export function question(
  key: string,
  overrides: Partial<Question> = {},
): Question {
  return {
    key,
    type: 'shortText',
    label: `Question ${key}`,
    help: null,
    placeholder: null,
    required: false,
    options: [],
    allowOther: false,
    maxChoices: null,
    minWords: null,
    maxWords: null,
    scale: null,
    ...overrides,
  };
}

export const SECTIONS: FormSection[] = [
  {
    key: 'about',
    title: 'About you',
    description: null,
    questions: [
      question('why', { required: true }),
      question('resume', { type: 'file' }),
      question('sample', { type: 'file' }),
    ],
  },
];

const HOUR = 60 * 60 * 1000;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

export function makeCycle(overrides: Partial<Cycle> = {}): Cycle {
  const copy: StageCopy = {
    label: 'Label',
    heading: 'Heading',
    body: 'Body',
    ctaLabel: null,
    ctaUrl: null,
  };
  return {
    id: `cycle-${randomUUID()}`,
    title: 'Winter',
    opensAt: fromNow(-HOUR),
    closesAt: fromNow(HOUR),
    intro: null,
    sections: SECTIONS,
    confirmation: { heading: 'Done', body: 'Thanks' },
    stages: Object.fromEntries(STAGES.map((stage) => [stage, copy])) as Record<
      Stage,
      StageCopy
    >,
    emails: {
      received: {
        subject: 'Got it, {{name}}',
        body: 'Hi {{name}}\n\n{{cycle}}',
      },
      update: { subject: 'Update on {{cycle}}', body: 'Hi {{name}}, sign in.' },
    },
    ...overrides,
  };
}

/** The same cycle after its close date. */
export function closed(cycle: Cycle): Cycle {
  return { ...cycle, closesAt: fromNow(-1000) };
}

const PAGE = randomUUID();
let edits = 0;

/** A review as one open page would save it: each is newer than the one before. */
export function fromOnePage<T extends object>(review: T) {
  return { ...review, basedOn: null, edit: { page: PAGE, number: ++edits } };
}

const stored = new Map<string, Buffer>();

/** Put in place of `getStore`, so tests leave no files behind. */
export function memoryStore(): FileStore {
  return {
    async put(pathname, bytes) {
      stored.set(pathname, bytes);
    },
    async get(pathname) {
      const bytes = stored.get(pathname);
      return bytes ? new Blob([new Uint8Array(bytes)]).stream() : null;
    },
    async delete(pathnames) {
      for (const pathname of pathnames) stored.delete(pathname);
    },
  };
}

export function storedPathnames(): string[] {
  return [...stored.keys()];
}

export const PDF = Buffer.from('%PDF-1.7\nhello\n%%EOF\n');

/** The parts of a .docx that are checked: the zip header and its entry names. */
export const DOCX = Buffer.from(
  'PK\x03\x04....[Content_Types].xml....word/document.xml....',
  'latin1',
);
