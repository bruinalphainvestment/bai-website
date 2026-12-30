/**
 * What the tests of the officers' pages share: the people in them, and what
 * officers do on a page. Everything a test opens is closed after it, and a test
 * fails when a page it opened reports an error.
 */
import { randomUUID } from 'node:crypto';

import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';

import type { Answers } from '../../lib/portal/types';
import {
  ADMIN_EMAIL,
  PORTAL,
  signIn as signInPage,
  submitApplication,
  type Person as Account,
} from './helpers';

/** Tests share one list of applicants, so each looks for names only it uses. */
const RUN = Math.random().toString(36).slice(2, 8);
let counter = 0;
export const unique = (word: string) => `${word}${RUN}${++counter}`;

/** Somebody signed in with a browser of their own. */
export type Person = Account & { context: BrowserContext };
export type Applicant = Person & { applicationId: string };

/** Does something in a page of this person's that is then closed. */
export async function inPage<T>(
  { context }: Pick<Person, 'context'>,
  act: (page: Page) => Promise<T>,
): Promise<T> {
  const page = await context.newPage();
  const result = await act(page);
  await page.close();
  return result;
}

async function newPerson(
  browser: Browser,
  name: string,
  email?: string,
): Promise<Person> {
  const context = await browser.newContext();
  const account = await inPage({ context }, (page) =>
    signInPage(page, name, { email }),
  );
  return { ...account, context };
}

/** Signs someone else in, in this person's browser, whose pages stay open. */
export const switchAccount = (
  person: Pick<Person, 'context'>,
  { name, email }: Account,
) => inPage(person, (tab) => signInPage(tab, name, { email }));

export async function addOfficer(
  page: Page,
  { name, email }: Account,
): Promise<void> {
  await page.getByLabel('Google account email').fill(email);
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Add officer' }).click();
  await expect(page.getByText(`Added ${email}`)).toBeVisible();
}

// ─── The people ──────────────────────────────────────────────────────────────

/** Avery is an admin, and Dana and Lee are reviewers. */
type Officers = { admin: Person; dana: Person; lee: Person };

type Steps = {
  signIn: (name: string, email?: string) => Promise<Person>;
  /** Signs someone in and submits an application, complete but for `answers`. */
  apply: (name: string, answers?: Answers) => Promise<Applicant>;
  /** One applicant for each ending, as in "Ivy Alpha" and "Ivy Beta". */
  applyEach: <Endings extends string[]>(
    name: string,
    ...endings: Endings
  ) => Promise<{ [Key in keyof Endings]: Applicant }>;
  open: (person: Person, path: string) => Promise<Page>;
  /** An applicant's page with the review showing. */
  openReview: (
    person: Person,
    applicant: Applicant,
    search?: string,
  ) => Promise<Page>;
  moveTo: (person: Person, applicant: Applicant, to: string) => Promise<void>;
};

/** Signed in once for all the tests that one worker runs. */
const WORKER = { scope: 'worker' } as const;

export const test = base.extend<Steps, Officers & { officers: Officers }>({
  officers: [
    async ({ browser }, provide) => {
      const officers = {
        admin: await newPerson(browser, 'Avery Admin', ADMIN_EMAIL),
        dana: await newPerson(browser, unique('Dana ')),
        lee: await newPerson(browser, unique('Lee ')),
      };
      await inPage(officers.admin, async (page) => {
        await page.goto('/review/officers');
        await addOfficer(page, officers.dana);
        await addOfficer(page, officers.lee);
      });
      await provide(officers);
      await closeAll(Object.values(officers));
    },
    WORKER,
  ],
  admin: [({ officers }, provide) => provide(officers.admin), WORKER],
  dana: [({ officers }, provide) => provide(officers.dana), WORKER],
  lee: [({ officers }, provide) => provide(officers.lee), WORKER],

  signIn: async ({ browser }, provide) => {
    const people: Person[] = [];
    await provide(async (name, email) => {
      const person = await newPerson(browser, name, email);
      people.push(person);
      return person;
    });
    await closeAll(people);
  },
  apply: ({ signIn }, provide) =>
    provide(async (name, answers = {}) => {
      const person = await signIn(name);
      const submitted = await inPage(person, (page) =>
        submitApplication(page, person, answers),
      );
      return { ...person, ...submitted };
    }),
  applyEach: ({ apply }, provide) =>
    provide(async (name, ...endings) => {
      const applicants: Applicant[] = [];
      for (const ending of endings) {
        applicants.push(await apply(`${name} ${ending}`));
      }
      return applicants as { [Key in keyof typeof endings]: Applicant };
    }),

  open: async ({}, provide) => {
    const pages: Page[] = [];
    const errors: string[] = [];
    await provide(async ({ context }, path) => {
      const page = await context.newPage();
      pages.push(page);
      page.on('pageerror', ({ message }) => {
        // Safari's engine reports each request that a new page cancels.
        if (/_rsc=\S* due to access control checks/.test(message)) return;
        errors.push(message);
      });
      await page.goto(path);
      return page;
    });
    await Promise.all(pages.map((page) => page.close()));
    expect(errors).toEqual([]);
  },
  openReview: ({ open }, provide) =>
    provide(async (person, { applicationId }, search = '') => {
      const page = await open(person, `/review/${applicationId}${search}`);
      await showReview(page);
      return page;
    }),
  moveTo: ({ openReview }, provide) =>
    provide(async (person, applicant, to) => {
      const page = await openReview(person, applicant);
      await moveOnPage(page, to);
      await page.close();
    }),
});

export { expect } from '@playwright/test';

// ─── What the server sends ───────────────────────────────────────────────────

/** Everything the server sends for a page: the HTML and the data inside it. */
export const htmlOf = async ({ context }: Person, path: string) =>
  (await context.request.get(path)).text();

/** Which of these texts a page is sent, in its HTML or in the data for it. */
export async function sentOf(
  person: Person,
  path: string,
  texts: string[],
): Promise<string[]> {
  // The data is a string in a script, so its quotes are escaped.
  const html = (await htmlOf(person, path)).replaceAll('\\"', '"');
  return texts.filter((text) => html.includes(text));
}

/** Whether a page is sent some text. A boolean, so a failure doesn't print the page. */
export const isSent = async (person: Person, path: string, text: string) =>
  (await htmlOf(person, path)).includes(text);

/** Saves a score without a page, as someone could who may not. Gives the status. */
export async function putScore(
  { id, context }: Person,
  { applicationId }: Applicant,
): Promise<number> {
  const response = await context.request.put(
    `/review/${applicationId}/my-review`,
    {
      headers: { origin: PORTAL.open },
      data: {
        account: id,
        round: 'application',
        score: 5,
        basedOn: null,
        edit: { page: randomUUID(), number: 1 },
      },
    },
  );
  return response.status();
}

// ─── On a page ───────────────────────────────────────────────────────────────

/** The part of the list's address that searches for a name. */
export const searchFor = (name: string) => `#q=${encodeURIComponent(name)}`;

export const heading = (page: Page) => page.getByRole('heading', { level: 1 });
/** The links to applicants in the list. */
export const listed = (page: Page) => page.locator('tbody').getByRole('link');
export const notes = (page: Page) => page.getByLabel('Notes');
export const saved = (page: Page) => page.getByText('Saved', { exact: true });
export const notSaved = (page: Page) =>
  page.getByText('Not saved.', { exact: true });
export const stage = (page: Page) =>
  page.getByRole('combobox', { name: 'Stage' });
export const score = (page: Page, value: number) =>
  page.getByRole('radio', { name: String(value), exact: true });
/** The score that is given, whichever it is. */
export const anyScore = (page: Page) =>
  page.getByRole('radio', { checked: true });

/** The radio button itself is invisible, under its number. */
export const giveScore = (page: Page, value: number) =>
  score(page, value).check({ force: true });

/** The review is behind a switch where it doesn't fit beside the answers. */
export async function showReview(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: /^Your review/ });
  if (await button.isVisible()) await button.click();
}

export const showActivity = (page: Page) =>
  page.getByText('Activity', { exact: true }).click();

export async function moveOnPage(page: Page, to: string): Promise<void> {
  await stage(page).selectOption(to);
  await expect(page.getByText('Not visible to the applicant')).toBeVisible();
}

/** How many this officer still has to score in this round. */
export async function expectLeft(page: Page, count: number): Promise<void> {
  await showReview(page);
  await expect(
    page.getByText(`${count} left to score`, { exact: true }),
  ).toBeVisible();
}

/** What a list or the release page does by itself while emails go out. */
export const refresh = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { next: { router: { refresh: () => void } } }
    ).next.router.refresh(),
  );

/** Saving is off while `isDown`. Leaving a page then loses what it sends last. */
export async function controlSaving(page: Page) {
  const saving = { isDown: false };
  await page.route('**/my-review', (route) =>
    saving.isDown ? route.abort() : route.continue(),
  );
  return saving;
}

/** Counts what the page asks the server to save from here on. */
export function countSaves(page: Page) {
  const saves = { count: 0 };
  page.on('request', (request) => {
    if (request.url().endsWith('/my-review')) saves.count += 1;
  });
  return saves;
}

/** Holds back whatever waits for `opened`, until `open` is called. */
export function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

function closeAll(people: Person[]) {
  return Promise.all(people.map(({ context }) => context.close()));
}
