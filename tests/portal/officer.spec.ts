import { randomUUID } from 'node:crypto';

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';

import type { Answers } from '../../lib/portal/types';
import { applicationCycleDoc } from '../../sanity/seed/application-content';
import {
  ADMIN_EMAIL,
  expectAccessible,
  PORTAL,
  remoteApplication,
  signIn as signInPage,
  submitApplication,
  type Person as Account,
} from './helpers';

/** Tests share one list of applicants, so each looks for names only it uses. */
const RUN = Math.random().toString(36).slice(2, 8);
let counter = 0;
const unique = (word: string) => `${word}${RUN}${++counter}`;

/** Somebody signed in with a browser of their own. */
type Person = Account & { context: BrowserContext };
type Applicant = Person & { applicationId: string };

/** Does something in a page of this person's that is then closed. */
async function inPage<T>(
  context: BrowserContext,
  act: (page: Page) => Promise<T>,
): Promise<T> {
  const page = await context.newPage();
  const result = await act(page);
  await page.close();
  return result;
}

async function signIn(
  browser: Browser,
  name: string,
  email?: string,
): Promise<Person> {
  const context = await browser.newContext();
  const account = await inPage(context, (page) =>
    signInPage(page, name, { email }),
  );
  return { ...account, context };
}

async function apply(
  browser: Browser,
  name: string,
  answers: Answers = {},
): Promise<Applicant> {
  const person = await signIn(browser, name);
  const submitted = await inPage(person.context, (page) =>
    submitApplication(page, person, answers),
  );
  return { ...person, ...submitted };
}

/** The parts of a .docx that are checked: the zip header and its entry names. */
const DOCX = Buffer.from(
  'PK\x03\x04....[Content_Types].xml....word/document.xml....',
  'latin1',
);

async function applyWithWord(
  browser: Browser,
  name: string,
): Promise<Applicant> {
  const person = await apply(browser, name);
  const upload = await person.context.request.post('/api/portal/files', {
    headers: { origin: PORTAL.open },
    multipart: {
      account: person.id,
      cycleId: applicationCycleDoc._id,
      questionKey: 'resume',
      file: {
        name: 'My resume.docx',
        mimeType: 'application/octet-stream',
        buffer: DOCX,
      },
    },
  });
  const { file } = (await upload.json()) as { file: { id: string } };
  await inPage(person.context, async (page) => {
    const application = await remoteApplication(page, person);
    await application.save({ resume: file.id });
    await application.submit();
  });
  return person;
}

async function addOfficer(page: Page, { name, email }: Account): Promise<void> {
  await page.getByLabel('Google account email').fill(email);
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Add officer' }).click();
  await expect(page.getByText(`Added ${email}`)).toBeVisible();
}

const pageErrors: string[] = [];
async function open(person: Person, path: string): Promise<Page> {
  const page = await person.context.newPage();
  page.on('pageerror', ({ message }) => {
    // Safari's engine reports each request that a new page cancels.
    if (/_rsc=\S* due to access control checks/.test(message)) return;
    pageErrors.push(message);
  });
  await page.goto(path);
  return page;
}

/** Everything the server sends for a page: the HTML and the data inside it. */
const htmlOf = async (person: Person, path: string) =>
  (await person.context.request.get(path)).text();

/** Whether a page is sent some text. A boolean, so a failure doesn't print the page. */
const isSent = async (person: Person, path: string, text: string) =>
  (await htmlOf(person, path)).includes(text);

/** The review is behind a switch where it doesn't fit beside the answers. */
async function showReview(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: /^Your review/ });
  if (await button.isVisible()) await button.click();
}

const notes = (page: Page) => page.getByLabel('Notes');
const score = (page: Page, value: number) =>
  page.getByRole('radio', { name: String(value), exact: true });
const saved = (page: Page) => page.getByText('Saved', { exact: true });
const stage = (page: Page) => page.getByRole('combobox', { name: 'Stage' });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/** An applicant's page with the review showing. */
async function openReview(
  person: Person,
  { applicationId }: Applicant,
  search = '',
): Promise<Page> {
  const page = await open(person, `/review/${applicationId}${search}`);
  await showReview(page);
  return page;
}

async function moveTo(
  person: Person,
  applicant: Applicant,
  to: string,
): Promise<void> {
  const page = await openReview(person, applicant);
  await stage(page).selectOption(to);
  await expect(page.getByText('Not visible to the applicant')).toBeVisible();
  await page.close();
}

/** What a list or the release page does by itself while emails go out. */
const refresh = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { next: { router: { refresh: () => void } } }
    ).next.router.refresh(),
  );

/** Saving is off while `isDown`. Leaving a page then loses what it sends last. */
async function controlSaving(page: Page) {
  const saving = { isDown: false };
  await page.route('**/my-review', (route) =>
    saving.isDown ? route.abort() : route.continue(),
  );
  return saving;
}

let admin: Person;
let dana: Person;
let lee: Person;

test.beforeAll(async ({ browser }) => {
  admin = await signIn(browser, 'Avery Admin', ADMIN_EMAIL);
  dana = await signIn(browser, unique('Dana '));
  lee = await signIn(browser, unique('Lee '));
  const page = await open(admin, '/review/officers');
  await addOfficer(page, dana);
  await addOfficer(page, lee);
  await page.close();
});

test.afterAll(async () => {
  await Promise.all([admin, dana, lee].map(({ context }) => context.close()));
});

test.afterEach(() => {
  expect(pageErrors.splice(0)).toEqual([]);
});

test('only officers get in, and only admins release or manage officers', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Ann '));
  const pages = [
    '/review',
    `/review/${applicant.applicationId}`,
    '/review/release',
    '/review/officers',
  ];
  for (const path of pages) {
    const response = await applicant.context.request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text()).not.toContain(dana.email);
  }
  const save = await applicant.context.request.put(
    `/review/${applicant.applicationId}/my-review`,
    {
      headers: { origin: PORTAL.open },
      data: {
        account: applicant.id,
        round: 'application',
        score: 5,
        basedOn: null,
        edit: { page: randomUUID(), number: 1 },
      },
    },
  );
  expect(save.status()).toBe(404);

  const visitor = await browser.newContext();
  const signedOut = await visitor.request.get('/review', { maxRedirects: 0 });
  expect(signedOut.status()).toBe(307);
  const { location = '' } = signedOut.headers();
  expect(new URL(location, PORTAL.open).pathname).toBe('/');

  for (const path of ['/review/release', '/review/officers']) {
    expect((await dana.context.request.get(path)).status()).toBe(404);
  }
  // The address of an application must not reach other sites.
  for (const path of pages) {
    expect(
      await isSent(
        admin,
        path,
        '<meta name="referrer" content="strict-origin"/>',
      ),
      path,
    ).toBe(true);
  }
  expect(
    (await dana.context.request.get('/review/not-an-application')).status(),
  ).toBe(404);
  const page = await open(dana, `/review#q=${applicant.email}`);
  await expect(page.getByRole('link', { name: applicant.name })).toBeVisible();
  await expect(
    page.getByRole('link', { name: /release|officers/i }),
  ).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    /noindex/,
  );

  await visitor.close();
  await applicant.context.close();
  await page.close();
});

test('never shows officers their own application', async ({ browser }) => {
  const both = await apply(browser, unique('Hal '));
  await inPage(admin.context, async (page) => {
    await page.goto('/review/officers');
    await addOfficer(page, both);
  });
  const own = `/review/${both.applicationId}`;
  expect((await dana.context.request.get(own)).status()).toBe(200);
  expect((await both.context.request.get(own)).status()).toBe(404);
  const save = async ({ applicationId }: Applicant) => {
    const response = await both.context.request.put(
      `/review/${applicationId}/my-review`,
      {
        headers: { origin: PORTAL.open },
        data: {
          account: both.id,
          round: 'application',
          score: 5,
          basedOn: null,
          edit: { page: randomUUID(), number: 1 },
        },
      },
    );
    return response.status();
  };
  const other = await apply(browser, unique('Jo '));
  expect(await save(other)).toBe(200);
  expect(await save(both)).toBe(404);

  const page = await open(both, '/review');
  await expect(page.getByText('Your own application is hidden.')).toBeVisible();
  expect(await isSent(both, '/review', other.applicationId)).toBe(true);
  expect(await isSent(both, '/review', both.applicationId)).toBe(false);
  const link = page.getByRole('link', { name: 'Download CSV' });
  const csv = (await link.getAttribute('href')) ?? '';
  expect(await isSent(both, csv, other.name)).toBe(true);
  expect(await isSent(both, csv, both.name)).toBe(false);

  await both.context.close();
  await other.context.close();
});

test('shows every kind of answer, safely', async ({ browser }) => {
  const applicant = await apply(browser, unique('Bea '), {
    linkedin: 'linkedin.com/in/bea',
  });
  const page = await open(dana, `/review/${applicant.applicationId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    applicant.name,
  );
  await expect(
    page.getByRole('list').filter({ hasText: 'Trading' }),
  ).toHaveText('TradingConsultingInvestment BankingWealth Management');
  await expect(page.getByText('8 of 10')).toBeVisible();
  await expect(page.getByText('Not answered:')).toBeVisible();
  await expect(page.getByText('Questions for us?')).toBeVisible();
  // What the top of the page says isn't said again. Another email address is.
  await expect(page.getByText('First and Last Name')).toHaveCount(0);
  await expect(page.getByText('sample@g.ucla.edu')).toBeVisible();
  await expect(page.getByText('Sophomore, Economics').first()).toBeAttached();
  await expect(page.getByText('120 words')).toBeVisible();
  const link = page.getByRole('link', { name: 'linkedin.com/in/bea' });
  await expect(link).toHaveAttribute('href', 'https://linkedin.com/in/bea');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);

  const word = await applyWithWord(browser, unique('Cal '));
  await page.goto(`/review/${word.applicationId}`);
  await expect(
    page.getByRole('link', { name: 'My resume.docx (downloads)' }),
  ).toHaveAttribute('download', 'My resume.docx');
  await expect(page.getByText(/^Word, \d+ KB$/)).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);

  await Promise.all([applicant, word].map(({ context }) => context.close()));
  await page.close();
});

test('cuts off neither a long name nor the facts beside it', async ({
  browser,
}) => {
  const majors = 'Mathematics / Economics and Statistics';
  const long = await apply(
    browser,
    `${unique('Maximiliana ')} de la Konstantinopoulou`,
    { majors },
  );
  const short = await apply(browser, unique('Mia '), { majors });
  const page = await open(dana, `/review/${long.applicationId}`);
  const bar = page.locator('.rv-bar');
  const facts = page
    .getByText(`Sophomore, ${majors}`)
    .filter({ visible: true });
  const isWhole = (element: HTMLElement | SVGElement) =>
    element.scrollWidth <= element.clientWidth &&
    element.scrollHeight <= element.clientHeight + 1;

  for (const { applicationId, name } of [long, short]) {
    await page.goto(`/review/${applicationId}`);
    for (const width of [320, 375, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await test.step(`${name} ${width}`, async () => {
        await expect(heading(page)).toHaveText(name);
        expect(await heading(page).evaluate(isWhole)).toBe(true);
        await expect(facts).toHaveCount(1);
        expect(await facts.evaluate(isWhole)).toBe(true);
        // Nothing in the bar sticks out of it.
        expect(await bar.evaluate(isWhole)).toBe(true);
      });
    }
  }
  await expect(bar.getByText(majors)).toBeVisible();

  await Promise.all([long, short].map(({ context }) => context.close()));
  await page.close();
});

test('hides other reviews until I score, in the page and in what is sent', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Eve '));
  const path = `/review/${applicant.applicationId}`;
  const secret = unique('secretnote');

  const first = await open(dana, path);
  await showReview(first);
  await expect(
    first.getByRole('group', { name: 'Application score 1 low, 5 high' }),
  ).toBeVisible();
  await notes(first).fill(`${secret} from Dana`);
  await score(first, 2).check({ force: true });
  await expect(saved(first)).toBeVisible();

  for (const url of [path, `${path}?reveal=application&averages=shown`]) {
    const html = (await htmlOf(lee, url)).replaceAll('\\"', '"');
    expect(html.includes('1 other review')).toBe(true);
    for (const hidden of [secret, '2 of 5', '"score":2']) {
      expect(html.includes(hidden), hidden).toBe(false);
    }
  }
  const list = await open(lee, `/review?averages=shown#q=${applicant.email}`);
  const row = list.getByRole('row').filter({ hasText: applicant.name });
  await expect(row).toContainText('1 score');
  await expect(row).not.toContainText('2.0');

  const second = await open(lee, path);
  await showReview(second);
  await notes(second).fill('Mine first');
  await expect(saved(second)).toBeVisible();
  await expect(second.getByText(secret)).toHaveCount(0);
  await score(second, 5).check({ force: true });
  await expect(second.getByText(`${secret} from Dana`)).toBeVisible();
  await expect(second.getByText('Average 3.5 from 2 scores')).toBeVisible();
  await second.getByText('Activity', { exact: true }).click();
  await expect(
    second.getByText(`Application review saved by ${lee.name}`),
  ).toBeVisible();

  // An admin can look first, on purpose.
  expect(await isSent(admin, path, secret)).toBe(false);
  const third = await open(admin, path);
  await showReview(third);
  await third.getByRole('link', { name: 'Show other reviews' }).click();
  await expect(third.getByText(`${secret} from Dana`)).toBeVisible();

  await applicant.context.close();
  await Promise.all([first, list, second, third].map((page) => page.close()));
});

test('saves notes by itself and never loses them', async ({ browser }) => {
  const name = unique('Fay ');
  const [one, two] = [
    await apply(browser, `${name} One`),
    await apply(browser, `${name} Two`),
  ];
  const list = `?sort=name#q=${encodeURIComponent(name)}`;
  const page = await open(dana, `/review/${one.applicationId}${list}`);
  await showReview(page);

  // A reload before the pause that saves.
  await notes(page).fill('Typed and reloaded');
  await page.reload();
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed and reloaded');
  await expect(saved(page)).toBeVisible();

  // Leaving right after typing, and coming back both ways.
  await notes(page).fill('Typed and left');
  await page.getByRole('link', { name: 'Next applicant' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(two.name);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(one.name);
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed and left');
  await expect
    .poll(() => isSent(dana, `/review/${one.applicationId}`, 'Typed and left'))
    .toBe(true);

  // No connection: say so, keep the text, and save when it is back.
  await page.route('**/my-review', (route) => route.abort());
  await notes(page).fill('Typed offline');
  await expect(page.getByText('Not saved.', { exact: true })).toBeVisible();
  await expect(page.getByText('Not saved. No connection.')).toBeVisible();
  await page.getByRole('link', { name: 'Next applicant' }).click();
  await expect(page.getByText('is not saved yet')).toBeVisible();
  await page.getByRole('link', { name: 'Open review' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(one.name);
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed offline');
  await page.unroute('**/my-review');
  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(saved(page)).toBeVisible();
  expect(
    await isSent(dana, `/review/${one.applicationId}`, 'Typed offline'),
  ).toBe(true);

  // Nothing an officer writes ends up in the address.
  expect(page.url()).not.toContain('Typed');
  await Promise.all([one, two].map(({ context }) => context.close()));
  await page.close();
});

test('keeps what two pages write in the same review', async ({ browser }) => {
  const applicant = await apply(browser, unique('Nia '));
  const laptop = await openReview(dana, applicant);
  const phone = await openReview(dana, applicant);

  // The phone hasn't seen these notes. Its score must not erase them.
  await notes(laptop).fill('From the laptop');
  await expect(saved(laptop)).toBeVisible();
  await score(phone, 3).check({ force: true });
  await expect(notes(phone)).toHaveValue('From the laptop');
  await expect(saved(phone)).toBeVisible();
  await expect(score(phone, 3)).toBeChecked();
  await expect(phone.getByText('These notes were also changed')).toHaveCount(0);

  // Both change the notes.
  await notes(laptop).fill('From the laptop, then more');
  const both = laptop.getByText('These notes were also changed');
  await expect(notes(laptop)).toHaveValue('From the laptop, then more');
  await expect(saved(laptop)).toBeVisible();
  await expect(score(laptop, 3)).toBeChecked();
  await expect(both).toHaveCount(0);
  await notes(phone).fill('From the phone');
  await expect(phone.getByText('These notes were also changed')).toBeVisible();
  await expect(notes(phone)).toHaveValue(
    'From the phone\n\nFrom the laptop, then more',
  );
  await expect(saved(phone)).toBeVisible();
  await phone.getByRole('button', { name: 'Dismiss' }).click();
  await expect(phone.getByText('These notes were also changed')).toHaveCount(0);

  // Both change the score.
  await score(phone, 2).check({ force: true });
  await expect(saved(phone)).toBeVisible();
  await score(laptop, 5).check({ force: true });
  await expect(
    laptop.getByText('Score here: 5. Score in another tab or device: 2.'),
  ).toBeVisible();
  await expect(notes(laptop)).toHaveValue(/^From the phone/);
  await laptop.getByRole('button', { name: 'Keep 2' }).click();
  await expect(score(laptop, 2)).toBeChecked();
  await expect(saved(laptop)).toBeVisible();

  const fresh = await openReview(dana, applicant);
  await expect(score(fresh, 2)).toBeChecked();
  await expect(notes(fresh)).toHaveValue(
    'From the phone\n\nFrom the laptop, then more',
  );
  await applicant.context.close();
  await Promise.all([laptop, phone, fresh].map((page) => page.close()));
});

test('saves notes that were left behind when the session ended', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Ola '));
  const again = await signIn(browser, dana.name, dana.email);
  const page = await openReview(again, applicant);
  await again.context.clearCookies();
  await notes(page).fill('Typed after the session ended');
  await expect(page.getByText('You are signed out.')).toBeVisible();

  // Coming back to the tab must not send the officer away from their notes.
  let refreshes = 0;
  page.on('request', (request) => {
    if (request.headers()['rsc']) refreshes += 1;
  });
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(page.getByText('You are signed out.')).toBeVisible();
  await expect(notes(page)).toHaveValue('Typed after the session ended');
  expect(refreshes).toBe(0);

  // Another officer in this tab hears nothing of it, and saves none of it.
  await inPage(again.context, (tab) =>
    signInPage(tab, lee.name, { email: lee.email }),
  );
  await page.getByRole('link', { name: 'All applicants' }).click();
  await expect(heading(page)).toContainText('applicants');
  await expect(page.getByText('not saved yet')).toHaveCount(0);

  // Any officers' page picks it up once the right one is back.
  const saving = await controlSaving(page);
  saving.isDown = true;
  await inPage(again.context, (tab) =>
    signInPage(tab, dana.name, { email: dana.email }),
  );
  await page.goto('/review');
  await expect(page.getByText('is not saved yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open review' })).toHaveAttribute(
    'href',
    `/review/${applicant.applicationId}?round=application`,
  );
  saving.isDown = false;
  await page.goto('/review');
  await expect
    .poll(() =>
      isSent(
        dana,
        `/review/${applicant.applicationId}`,
        'Typed after the session ended',
      ),
    )
    .toBe(true);
  await expect(page.getByText('is not saved yet')).toHaveCount(0);

  await applicant.context.close();
  await again.context.close();
});

test('shows what was typed when a reload overtakes the save', async ({
  browser,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    'Playwright can’t hold back an old page’s requests in Safari’s engine.',
  );
  const applicant = await apply(browser, unique('Quin '));
  const path = `/review/${applicant.applicationId}`;
  const page = await openReview(dana, applicant);

  // The server makes the new page, then stores the notes, then both arrive.
  let isRendered = () => {};
  const rendered = new Promise<void>((resolve) => {
    isRendered = resolve;
  });
  await page.route('**/my-review', async (route) => {
    await rendered;
    await route.continue();
  });
  await page.route(
    ({ pathname }) => pathname === path,
    async (route) => {
      if (!route.request().isNavigationRequest()) return route.continue();
      const stored = page.waitForResponse('**/my-review');
      const response = await route.fetch();
      isRendered();
      await stored;
      // Time for the old page to hear that it is saved.
      await new Promise((resolve) => setTimeout(resolve, 100));
      await route.fulfill({ response });
    },
  );
  await notes(page).fill('Typed right before a reload');
  await page.reload();
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed right before a reload');
  await expect(page.getByText('These notes were also changed')).toHaveCount(0);

  await applicant.context.close();
  await page.close();
});

test('does not bring back text or a score that was removed', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Pam '));
  const path = `/review/${applicant.applicationId}`;
  const page = await openReview(dana, applicant);

  // The first save arrives, but its answer doesn't. Then nothing gets through.
  let hasArrived = false;
  await page.route('**/my-review', async (route) => {
    if (hasArrived) return route.abort();
    await route.fetch();
    hasArrived = true;
  });
  await notes(page).fill('Good answer, bad typpo');
  await expect.poll(() => hasArrived).toBe(true);
  await notes(page).fill('Good answer');
  await page.goto('about:blank');
  await page.unroute('**/my-review');
  await page.goto(path);
  await showReview(page);
  await expect(notes(page)).toHaveValue('Good answer');
  await expect(saved(page)).toBeVisible();
  await expect(notes(page)).toHaveValue('Good answer');
  expect(await isSent(dana, path, 'typpo')).toBe(false);

  await score(page, 4).check({ force: true });
  await expect(saved(page)).toBeVisible();
  const saving = await controlSaving(page);
  saving.isDown = true;
  await page.getByRole('button', { name: 'Clear score' }).click();
  await expect(page.getByText('Not saved.', { exact: true })).toBeVisible();
  await page.goto('about:blank');
  saving.isDown = false;
  await page.goto(path);
  await showReview(page);
  await expect(saved(page)).toBeVisible();
  await expect(score(page, 4)).not.toBeChecked();
  await page.reload();
  await showReview(page);
  await expect(notes(page)).toHaveValue('Good answer');
  await expect(score(page, 4)).not.toBeChecked();

  await applicant.context.close();
  await page.close();
});

test('warns before closing a page with something unsaved, and forgets old drafts', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Rae '));
  const page = await openReview(dana, applicant);
  const saving = await controlSaving(page);
  saving.isDown = true;
  // Still waiting to be sent: nothing has failed yet.
  await notes(page).pressSequentially('Hi');
  const [dialog] = await Promise.all([
    page.waitForEvent('dialog'),
    page.close({ runBeforeUnload: true }),
  ]);
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await expect(notes(page)).toHaveValue('Hi');

  await page.goto('/review/not-an-application');
  const countDrafts = () =>
    page.evaluate(
      () =>
        Object.keys(sessionStorage).filter((key) =>
          key.startsWith('bai-review:'),
        ).length,
    );
  expect(await countDrafts()).toBe(1);
  await page.evaluate(() => {
    for (const [key, text] of Object.entries(sessionStorage)) {
      if (!key.startsWith('bai-review:')) continue;
      const draft = JSON.parse(text as string);
      draft.editedAt -= 25 * 60 * 60 * 1000;
      sessionStorage.setItem(key, JSON.stringify(draft));
    }
  });
  saving.isDown = false;
  await page.goto('/review');
  await expect.poll(countDrafts).toBe(0);
  expect(await isSent(dana, `/review/${applicant.applicationId}`, '>Hi<')).toBe(
    false,
  );

  await applicant.context.close();
  await page.close();
});

test('saves what was just typed when the officer signs out', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Val '));
  const leaving = await signIn(browser, dana.name, dana.email);
  const page = await openReview(leaving, applicant);
  await notes(page).fill('Typed right before signing out');
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${PORTAL.open}/`);
  expect(
    await page.evaluate(() => Object.values(sessionStorage).join()),
  ).not.toContain('Typed right');
  expect(
    await isSent(
      dana,
      `/review/${applicant.applicationId}`,
      'Typed right before signing out',
    ),
  ).toBe(true);
  await applicant.context.close();
  await leaving.context.close();
});

test('leads back to another round that did not save', async ({ browser }) => {
  const name = unique('Uma ');
  const applicant = await apply(browser, `${name} One`);
  const other = await apply(browser, `${name} Two`);
  const page = await openReview(dana, applicant, '?round=application');
  const round = (label: RegExp) => page.getByRole('button', { name: label });
  const saving = await controlSaving(page);
  saving.isDown = true;
  await notes(page).fill('About the application');
  await expect(page.getByText('Not saved.', { exact: true })).toBeVisible();
  // It is on screen and says so itself.
  await expect(page.getByText('Keep this tab open')).toHaveCount(0);
  await expect(round(/^Application.*not saved/)).toHaveCount(0);

  await round(/^Coffee chat/).click();
  await expect(notes(page)).toHaveValue('');
  await expect(
    page.getByText('Your application review of this applicant is not saved'),
  ).toBeVisible();
  await expect(round(/^Application.*not saved/)).toBeVisible();
  await expectAccessible(page);
  // Works without a connection, so it asks the server nothing.
  await page.getByRole('button', { name: 'Open review' }).click();
  await expect(notes(page)).toHaveValue('About the application');
  await expect(page).toHaveURL(/round=application/);
  await expect(page.getByText('Keep this tab open')).toHaveCount(0);

  // From another applicant, whose own round is a different one.
  await page.goto(`/review/${other.applicationId}?round=finalRound`);
  await page.getByRole('link', { name: 'Open review' }).click();
  await expect(heading(page)).toHaveText(applicant.name);
  await showReview(page);
  await expect(notes(page)).toHaveValue('About the application');
  saving.isDown = false;
  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(saved(page)).toBeVisible();

  await applicant.context.close();
  await other.context.close();
  await page.close();
});

test('refuses to save one officer’s notes as another’s', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Gus '));
  const other = await signIn(browser, lee.name, lee.email);
  const page = await open(other, `/review/${applicant.applicationId}`);
  await showReview(page);
  await inPage(other.context, (tab) =>
    signInPage(tab, dana.name, { email: dana.email }),
  );
  await notes(page).fill('Lee wrote this');
  await expect(
    page.getByText('This browser is signed in to a different account.'),
  ).toBeVisible();
  expect(
    await isSent(dana, `/review/${applicant.applicationId}`, 'Lee wrote this'),
  ).toBe(false);
  await applicant.context.close();
  await other.context.close();
});

test('changes no stage in the name of someone who signed in since', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Gil '));
  const other = await signIn(browser, lee.name, lee.email);
  const page = await openReview(other, applicant);
  await inPage(other.context, (tab) =>
    signInPage(tab, dana.name, { email: dana.email }),
  );
  await stage(page).selectOption('accepted');
  await expect(
    page.getByText(
      'The stage was not saved. Reload the page before trying again.',
    ),
  ).toBeVisible();
  await expect(stage(page)).toHaveValue('applied');

  // The page is Dana's after a reload, and then it works.
  await page.reload();
  await showReview(page);
  await expect(stage(page)).toHaveValue('applied');
  await stage(page).selectOption('accepted');
  await expect(page.getByText('Not visible to the applicant')).toBeVisible();
  await page.getByText('Activity', { exact: true }).click();
  await expect(
    page.getByText(`Stage changed from Applied to Accepted by ${dana.email}`),
  ).toBeVisible();
  await expect(page.getByText(`by ${lee.email}`)).toHaveCount(0);

  await applicant.context.close();
  await other.context.close();
});

test('releases, sends and adds nothing in the name of another admin', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Gwen '));
  await moveTo(dana, applicant, 'finalRound');
  const second = await signIn(browser, unique('Ada '));
  await inPage(admin.context, async (page) => {
    await page.goto('/review/officers');
    await page.getByLabel('Role').selectOption('admin');
    await addOfficer(page, second);
  });

  const shared = await signIn(browser, admin.name, ADMIN_EMAIL);
  const release = await open(shared, '/review/release');
  const officers = await open(shared, '/review/officers');
  const detail = await openReview(shared, applicant);
  await inPage(shared.context, (tab) =>
    signInPage(tab, second.name, { email: second.email }),
  );
  const reload = 'Reload the page before trying again.';

  const box = release.getByRole('checkbox', { name: applicant.email });
  const confirm = async () => {
    await release.getByRole('button', { name: 'Review and release' }).click();
    await release.getByRole('button', { name: 'Release 1 decision' }).click();
  };
  await box.check();
  await confirm();
  await expect(
    release.getByText(`No decisions were released. ${reload}`),
  ).toBeVisible();
  await expect(box).toBeChecked();
  expect(await isSent(applicant, '/status', 'invited to interview')).toBe(
    false,
  );

  const nobody = `${unique('nobody')}@example.com`;
  await officers.getByLabel('Google account email').fill(nobody);
  await officers.getByRole('button', { name: 'Add officer' }).click();
  await expect(
    officers.getByText(`No change was made. ${reload}`),
  ).toBeVisible();
  expect(await isSent(admin, '/review/officers', nobody)).toBe(false);

  await detail.getByText('Activity', { exact: true }).click();
  await detail.getByRole('button', { name: 'Resend email' }).click();
  await expect(
    detail.getByText(`The email was not sent. ${reload}`),
  ).toBeVisible();

  await release.reload();
  await box.check();
  await confirm();
  await expect(release.getByText('Released to 1 applicant.')).toBeVisible();
  expect(await isSent(applicant, '/status', 'invited to interview')).toBe(true);
  await detail.reload();
  await showReview(detail);
  await detail.getByText('Activity', { exact: true }).click();
  await expect(
    detail.getByText(`Interview released by ${second.email}`),
  ).toBeVisible();
  await detail.getByRole('button', { name: 'Resend email' }).first().click();
  await expect(
    detail.getByText('Not sent. Email is not set up.'),
  ).toBeVisible();
  await expect(
    detail.getByText(`Email resend requested by ${second.email}`),
  ).toBeVisible();

  await Promise.all(
    [applicant, second, shared].map(({ context }) => context.close()),
  );
});

test('moves through the filtered list with the keyboard, but not while typing', async ({
  browser,
}) => {
  const name = unique('Ivy ');
  const people = [
    await apply(browser, `${name} Alpha`),
    await apply(browser, `${name} Beta`),
    await apply(browser, `${name} Gamma`),
  ];
  const page = await open(
    dana,
    `/review?sort=name&todo=application#q=${encodeURIComponent(name)}`,
  );
  const heading = page.getByRole('heading', { level: 1 });
  await page.getByRole('link', { name: `${name} Alpha` }).click();
  await expect(heading).toHaveText(`${name} Alpha`);
  await expect(page.getByText('1 of 3')).toBeAttached();

  // Scoring takes Alpha out of "left to score", and next still leads to Beta.
  await page.keyboard.press('4');
  await showReview(page);
  await expect(score(page, 4)).toBeChecked();
  await expect(saved(page)).toBeVisible();
  await page.keyboard.press('j');
  await expect(heading).toHaveText(`${name} Beta`);
  await expect(heading).toBeFocused();
  await showReview(page);
  await notes(page).focus();
  await page.keyboard.type('jk 3');
  await expect(notes(page)).toHaveValue('jk 3');
  await expect(heading).toHaveText(`${name} Beta`);
  await expect(score(page, 3)).not.toBeChecked();
  await notes(page).blur();
  await page.keyboard.press('j');
  await expect(heading).toHaveText(`${name} Gamma`);
  await page.keyboard.press('k');
  await expect(heading).toHaveText(`${name} Beta`);

  await Promise.all(people.map(({ context }) => context.close()));
  await page.close();
});

test('leads from one unscored applicant to the next, and back to the list', async ({
  browser,
}) => {
  const name = unique('Oak ');
  const people = [
    await apply(browser, `${name} Alpha`),
    await apply(browser, `${name} Beta`),
    await apply(browser, `${name} Gamma`),
    await apply(browser, `${name} Delta`),
  ];
  const [alpha, beta, gamma, delta] = people as [
    Applicant,
    Applicant,
    Applicant,
    Applicant,
  ];
  // Delta has a decision, so nobody scores it any more.
  await moveTo(dana, delta, 'rejected');
  const search = `?sort=name#q=${encodeURIComponent(name)}`;
  const page = await open(dana, `/review${search}`);
  await page.getByRole('link', { name: beta.name }).click();
  await expect(heading(page)).toHaveText(beta.name);
  const next = page.getByRole('link', { name: 'Next unscored' });
  const progress = async (text: string) => {
    await showReview(page);
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  };
  await progress('3 left to score');

  // Notes and a score that are still on their way when the officer goes on.
  let letThrough = () => {};
  const gate = new Promise<void>((resolve) => {
    letThrough = resolve;
  });
  await page.route('**/my-review', async (route) => {
    await gate;
    await route.continue();
  });
  await notes(page).fill('Typed before going on');
  await notes(page).blur();
  await page.keyboard.press('4');
  await progress('2 left to score');
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await expect(heading(page)).toBeFocused();

  // Past the end of the list it starts over, without what was just scored.
  await next.click();
  await expect(heading(page)).toHaveText(alpha.name);
  await progress('2 left to score');
  letThrough();
  await expect
    .poll(() =>
      isSent(dana, `/review/${beta.applicationId}`, 'Typed before going on'),
    )
    .toBe(true);
  await page.keyboard.press('3');
  await expect(saved(page)).toBeVisible();
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(gamma.name);

  // The last one: the same button now leads to the list as it was.
  await expect(next).toHaveCount(0);
  await progress('1 left to score');
  await notes(page).fill('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await notes(page).blur();
  await page.keyboard.press('5');
  await expect(page.getByText('left to score')).toHaveCount(0);
  await expect(saved(page)).toBeVisible();
  await page.getByRole('link', { name: 'Back to applicants' }).click();
  await expect(page).toHaveURL(new RegExp(`/review\\?sort=name#q=Oak`));
  await expect(page.locator('tbody').getByRole('link')).toHaveCount(4);

  await Promise.all(people.map(({ context }) => context.close()));
  await page.close();
});

test('stays in the round of the filter when applicants are moved meanwhile', async ({
  browser,
}) => {
  const name = unique('Pip ');
  const alpha = await apply(browser, `${name} Alpha`);
  const beta = await apply(browser, `${name} Beta`);
  const delta = await apply(browser, `${name} Delta`);
  const gamma = await apply(browser, `${name} Gamma`);
  const page = await open(
    lee,
    `/review?stage=applied&sort=name#q=${encodeURIComponent(name)}`,
  );
  const left = async (count: number) => {
    await showReview(page);
    await expect(
      page.getByText(`${count} left to score`, { exact: true }),
    ).toBeVisible();
  };
  await page
    .getByRole('link', { name: /^(Start|Continue) reviewing$/ })
    .click();
  await expect(heading(page)).toHaveText(alpha.name);
  await left(4);

  // Beta isn't in this round any more, so nobody is led there.
  await moveTo(dana, beta, 'coffeeChat');
  await page.keyboard.press('4');
  await left(2);
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(delta.name);
  await left(2);

  // Gamma is moved after this page was read, and still gets no other round's score.
  await moveTo(dana, gamma, 'coffeeChat');
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await left(1);
  await expect(stage(page)).toHaveValue('coffeeChat');
  await expect(
    page.getByRole('group', { name: 'Application score' }),
  ).toBeVisible();
  await page.keyboard.press('3');
  await expect(saved(page)).toBeVisible();
  await page.getByRole('button', { name: 'Coffee chat' }).click();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);

  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(delta.name);
  await page.keyboard.press('2');
  await showReview(page);
  await expect(saved(page)).toBeVisible();
  await expect(page.getByText('left to score')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Next unscored' })).toHaveCount(
    0,
  );
  await page.keyboard.press('n');
  await expect(page).toHaveURL(/\/review\?stage=applied&sort=name#q=Pip/);

  await Promise.all(
    [alpha, beta, gamma, delta].map(({ context }) => context.close()),
  );
  await page.close();
});

test('does not queue an applicant again whom the officer scored and moved', async ({
  browser,
}) => {
  const name = unique('Rue ');
  const alpha = await apply(browser, `${name} Alpha`);
  const beta = await apply(browser, `${name} Beta`);
  const gamma = await apply(browser, `${name} Gamma`);
  await moveTo(lee, gamma, 'coffeeChat');
  const page = await open(
    dana,
    `/review?sort=name#q=${encodeURIComponent(name)}`,
  );
  const left = async (count: number) => {
    await showReview(page);
    await expect(
      page.getByText(`${count} left to score`, { exact: true }),
    ).toBeVisible();
  };
  await page.getByRole('link', { name: alpha.name }).click();
  await expect(heading(page)).toHaveText(alpha.name);
  await left(2);
  await page.keyboard.press('5');
  await expect(saved(page)).toBeVisible();
  await stage(page).selectOption('coffeeChat');
  await expect(page.getByText('Not visible to the applicant')).toBeVisible();
  await left(1);
  await page.reload();
  await left(1);

  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(beta.name);
  await left(1);
  await page.keyboard.press('4');
  await expect(saved(page)).toBeVisible();
  await expect(page.getByText('left to score')).toHaveCount(0);

  // That was the last application, so the coffee chats are next.
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await left(2);
  await expect(
    page.getByRole('group', { name: 'Coffee chat score' }),
  ).toBeVisible();
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(alpha.name);

  await Promise.all([alpha, beta, gamma].map(({ context }) => context.close()));
  await page.close();
});

test('opens a decided applicant on the last scored round, where keys give no score', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Una '));
  await moveTo(lee, applicant, 'coffeeChat');
  await inPage(lee.context, async (page) => {
    await page.goto(`/review/${applicant.applicationId}`);
    await showReview(page);
    await score(page, 2).check({ force: true });
    await expect(saved(page)).toBeVisible();
  });
  await moveTo(lee, applicant, 'rejected');
  const path = `/review/${applicant.applicationId}`;
  const html = (await htmlOf(dana, path)).replaceAll('\\"', '"');
  for (const hidden of ['"average":', '"score":2']) {
    expect(html.includes(hidden), hidden).toBe(false);
  }

  const page = await openReview(dana, applicant);
  let saves = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/my-review')) saves += 1;
  });
  const round = (name: string) => page.getByRole('button', { name });
  await expect(round('Coffee chat')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('4');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  expect(saves).toBe(0);

  // A click counts, and so do the keys while the scores have the focus.
  await score(page, 3).check({ force: true });
  await expect(saved(page)).toBeVisible();
  await page.keyboard.press('4');
  await expect(score(page, 4)).toBeChecked();
  await expect(saved(page)).toBeVisible();

  await page.reload();
  await showReview(page);
  await page.keyboard.press('1');
  await expect(score(page, 4)).toBeChecked();
  await round('Interview').click();
  await page.keyboard.press('5');
  await expect(score(page, 5)).toBeChecked();
  await expect(saved(page)).toBeVisible();

  await applicant.context.close();
  await page.close();
});

test('changes no stage that another officer changed since', async ({
  browser,
}) => {
  const applicant = await apply(browser, unique('Vic '));
  const page = await openReview(dana, applicant);
  await moveTo(lee, applicant, 'finalRound');
  await expect(stage(page)).toHaveValue('applied');
  await stage(page).selectOption('rejected');
  await expect(
    page.getByText(
      'Another officer moved this applicant to Interview. Review the change, then select a stage again.',
    ),
  ).toBeVisible();
  await expect(stage(page)).toHaveValue('finalRound');

  await stage(page).selectOption('rejected');
  await expect(page.getByText('Another officer moved')).toHaveCount(0);
  await page.getByText('Activity', { exact: true }).click();
  await expect(
    page.getByText(
      `Stage changed from Interview to Not selected by ${dana.email}`,
    ),
  ).toBeVisible();
  await expect(stage(page)).toHaveValue('rejected');

  await applicant.context.close();
  await page.close();
});

test('tells the browser who is left to score, and nothing about other scores', async ({
  browser,
}) => {
  const name = unique('Fir ');
  const one = await apply(browser, `${name} One`);
  const two = await apply(browser, `${name} Two`);
  const secret = unique('secretnote');
  const first = await openReview(dana, two);
  await notes(first).fill(secret);
  await score(first, 2).check({ force: true });
  await expect(saved(first)).toBeVisible();

  const html = (
    await htmlOf(lee, `/review/${one.applicationId}?averages=shown`)
  ).replaceAll('\\"', '"');
  expect(html.includes(two.applicationId)).toBe(true);
  for (const hidden of [secret, two.name, '"average":', '"score":2']) {
    expect(html.includes(hidden), hidden).toBe(false);
  }

  await one.context.close();
  await two.context.close();
  await first.close();
});

test('lists the keys, which do nothing behind the list or while typing', async ({
  browser,
}) => {
  const name = unique('Elm ');
  const one = await apply(browser, `${name} One`);
  const two = await apply(browser, `${name} Two`);
  const page = await openReview(
    dana,
    one,
    `?sort=name#q=${encodeURIComponent(name)}`,
  );
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });

  await notes(page).focus();
  await page.keyboard.type('Why?');
  await expect(notes(page)).toHaveValue('Why?');
  await expect(dialog).toBeHidden();
  await notes(page).blur();

  await page.keyboard.press('?');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Next unscored applicant');
  await expectAccessible(page);
  for (const key of ['3', 'n', 'j']) await page.keyboard.press(key);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(heading(page)).toHaveText(one.name);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);

  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  }
  await page.keyboard.press('j');
  await expect(heading(page)).toHaveText(two.name);

  await one.context.close();
  await two.context.close();
  await page.close();
});

test('ignores a score key while the next applicant is loading', async ({
  browser,
}) => {
  const name = unique('Sky ');
  const alpha = await apply(browser, `${name} Alpha`);
  const beta = await apply(browser, `${name} Beta`);
  const page = await openReview(
    dana,
    alpha,
    `?sort=name#q=${encodeURIComponent(name)}`,
  );
  let saves = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/my-review')) saves += 1;
  });
  let letThrough = () => {};
  const gate = new Promise<void>((resolve) => {
    letThrough = resolve;
  });
  await page.route(
    ({ pathname }) => pathname === `/review/${beta.applicationId}`,
    async (route) => {
      await gate;
      await route.continue();
    },
  );

  await page.keyboard.press('j');
  await page.keyboard.press('3');
  await expect(heading(page)).toHaveText(alpha.name);
  await page.keyboard.press('4');
  letThrough();
  await expect(heading(page)).toHaveText(beta.name);
  await showReview(page);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  expect(saves).toBe(0);

  await page.keyboard.press('5');
  await expect(saved(page)).toBeVisible();
  await expect(score(page, 5)).toBeChecked();
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(alpha.name);
  await showReview(page);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);

  await alpha.context.close();
  await beta.context.close();
  await page.close();
});

test('ignores a score key once any link on the page was followed', async ({
  browser,
}) => {
  const name = unique('Zoe ');
  const alpha = await apply(browser, `${name} Alpha`);
  const beta = await apply(browser, `${name} Beta`);
  const page = await openReview(dana, alpha);
  const saving = await controlSaving(page);
  // While this is false, the pages behind the links below don't answer.
  let isOpen = true;
  await page.route(
    ({ pathname }) =>
      ['/', '/review', `/review/${alpha.applicationId}`].includes(pathname),
    async (route) => {
      while (!isOpen) await new Promise((resolve) => setTimeout(resolve, 50));
      await route.continue().catch(() => {});
    },
  );
  saving.isDown = true;
  await notes(page).fill('Not saved yet');
  await expect(page.getByText('Not saved.', { exact: true })).toBeVisible();
  await page.goto(`/review/${beta.applicationId}`);
  await showReview(page);
  const openIt = page.getByRole('link', { name: 'Open review' });
  await expect(openIt).toBeVisible();
  isOpen = false;

  for (const link of [
    openIt,
    page.getByRole('link', { name: 'All applicants' }),
    page.getByRole('banner').getByRole('link').first(),
    openIt,
  ]) {
    await link.click();
    await page.keyboard.press('3');
    await expect(heading(page)).toHaveText(beta.name);
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  }
  saving.isDown = false;
  isOpen = true;
  await expect(heading(page)).toHaveText(alpha.name);
  await showReview(page);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  // Here the keys work again.
  await page.keyboard.press('4');
  await expect(score(page, 4)).toBeChecked();
  await expect(saved(page)).toBeVisible();

  await alpha.context.close();
  await beta.context.close();
  await page.close();
});

test('keeps the order of the list while its applicants are scored', async ({
  browser,
}) => {
  const name = unique('Tao ');
  const people = [
    await apply(browser, `${name} Alpha`),
    await apply(browser, `${name} Beta`),
    await apply(browser, `${name} Gamma`),
  ];
  const search = `?sort=application#q=${encodeURIComponent(name)}`;
  const page = await open(dana, `/review${search}`);
  await page.getByRole('link', { name: `${name} Beta` }).click();
  await expect(heading(page)).toHaveText(`${name} Beta`);
  await page.keyboard.press('5');
  await showReview(page);
  await expect(saved(page)).toBeVisible();

  // Beta is now first in the list, which would make Alpha the next one.
  await page.reload();
  await expect(page.getByText('2 of 3', { exact: true })).toBeAttached();
  await page.keyboard.press('j');
  await expect(heading(page)).toHaveText(`${name} Gamma`);
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(`${name} Beta`);
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(`${name} Alpha`);

  // The list itself has the new order, and opening someone there starts anew.
  await page.getByRole('link', { name: 'All applicants' }).click();
  await page.getByRole('link', { name: `${name} Beta` }).click();
  await expect(page.getByText('1 of 3', { exact: true })).toBeAttached();

  await Promise.all(people.map(({ context }) => context.close()));
  await page.close();
});

test('keeps the list’s filters in the address', async ({ browser }) => {
  const name = unique('Kit ');
  const people = [
    await apply(browser, `${name} Alpha`),
    await apply(browser, `${name} Beta`),
  ];
  const mover = await open(dana, `/review/${people[1]?.applicationId}`);
  await showReview(mover);
  await stage(mover).selectOption('coffeeChat');
  await expect(mover.getByText('Not visible to the applicant')).toBeVisible();

  const page = await open(dana, '/review');
  const names = () => page.locator('tbody').getByRole('link');
  await page.getByLabel('Search by name or email').fill(name);
  await expect(names()).toHaveText([`${name} Beta`, `${name} Alpha`]);
  await expect(page).toHaveURL(/\/review#q=Kit/);

  const width = page.viewportSize()?.width ?? 0;
  if (width >= 1024) {
    await page.getByRole('button', { name: 'Applicant' }).click();
    await page
      .getByRole('navigation', { name: 'Stage' })
      .getByRole('link', { name: 'Coffee Chat 1' })
      .click();
  } else {
    await page.getByLabel('Sort').selectOption('name');
    await stage(page).selectOption('coffeeChat');
  }
  await expect(page).toHaveURL(/stage=coffeeChat.*sort=name/);
  await expect(names()).toHaveText([`${name} Beta`]);

  await page.reload();
  await expect(names()).toHaveText([`${name} Beta`]);
  await names().first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `${name} Beta`,
  );
  await page.goBack();
  await expect(page.getByLabel('Search by name or email')).toHaveValue(
    name.trim(),
  );
  await expect(names()).toHaveText([`${name} Beta`]);

  await page.getByLabel('Search by name or email').fill('nobody at all');
  await expect(page.getByText('No applicants match.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all applicants' }).click();
  await expect(names().first()).toBeVisible();

  const csv = await dana.context.request.get(
    (await page
      .getByRole('link', { name: 'Download CSV' })
      .getAttribute('href')) ?? '',
  );
  expect(await csv.text()).toContain(`${name} Alpha`);

  await Promise.all(people.map(({ context }) => context.close()));
  await mover.close();
  await page.close();
});

test('starts with the first applicant left to score', async ({ browser }) => {
  const name = unique('Wes ');
  const people = [
    await apply(browser, `${name} Alpha`),
    await apply(browser, `${name} Beta`),
  ];
  const page = await open(
    dana,
    `/review?sort=name#q=${encodeURIComponent(name)}`,
  );
  await expect(page.getByText(/^\d+ of \d+ scored$/)).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: `${name} Alpha` });
  await expect(row).toContainText('Sophomore, Economics');
  const start = page.getByRole('link', {
    name: /^(Start|Continue) reviewing$/,
  });
  await start.click();
  await expect(heading(page)).toHaveText(`${name} Alpha`);
  await expect(page.getByText('1 of 2', { exact: true })).toBeAttached();
  await page.keyboard.press('4');
  await showReview(page);
  await expect(saved(page)).toBeVisible();

  await page.getByRole('link', { name: 'All applicants' }).click();
  await expect(row).toContainText('4.0');
  await page.getByLabel('Not scored by you').check();
  await expect(page.locator('tbody').getByRole('link')).toHaveText([
    `${name} Beta`,
  ]);
  await expect(page).toHaveURL(/unscored=1/);
  await start.click();
  await expect(heading(page)).toHaveText(`${name} Beta`);

  await Promise.all(people.map(({ context }) => context.close()));
  await page.close();
});

test('moves several applicants at once, which no applicant can see', async ({
  browser,
}) => {
  const name = unique('Xan ');
  const alpha = await apply(browser, `${name} Alpha`);
  const beta = await apply(browser, `${name} Beta`);
  const gamma = await apply(browser, `${name} Gamma`);
  const page = await open(dana, '/review?sort=name');
  const search = page.getByLabel('Search by name or email');
  const all = page.getByRole('checkbox', { name: 'Select all shown' });
  const bar = page.getByRole('region', { name: 'Selected applicants' });

  await page.locator('body').press('/');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await page.keyboard.type(name);
  await page.getByRole('checkbox', { name: `Select ${beta.name}` }).check();
  await expect(bar.getByText('1 selected')).toBeVisible();

  // A search, a stage and "Not scored by you" can hide them, and they stay.
  await search.fill(alpha.name);
  await expect(bar.getByText('1 selected, 1 not shown')).toBeVisible();
  await expect(all).not.toBeChecked();
  await all.check();
  await expect(bar.getByText('2 selected, 1 not shown')).toBeVisible();
  await search.fill(name);
  await expect(page.locator('tbody').getByRole('link')).toHaveCount(3);
  await expect(bar.getByText('2 selected', { exact: true })).toBeVisible();
  await page.getByLabel('Not scored by you').check();
  await expect(bar.getByText('2 selected', { exact: true })).toBeVisible();
  if (await stage(page).isVisible()) {
    await stage(page).selectOption('accepted');
  } else {
    await page
      .getByRole('navigation', { name: 'Stage' })
      .getByRole('link', { name: 'Accepted 0' })
      .click();
  }
  await expect(page.getByText('No applicants match.')).toBeVisible();
  await expect(bar.getByText('2 selected, 2 not shown')).toBeVisible();
  await bar.getByRole('combobox', { name: 'Move to' }).selectOption('rejected');
  await bar.getByRole('button', { name: 'Move', exact: true }).click();
  const hidden = page.getByRole('dialog', { name: 'Move 2 applicants' });
  await expect(hidden.getByRole('listitem')).toHaveText([
    `${alpha.name}, Applied`,
    `${beta.name}, Applied`,
  ]);
  await hidden.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Show all applicants' }).click();
  await search.fill(name);
  await expect(page.locator('tbody').getByRole('link')).toHaveCount(3);
  // The box takes out only the applicants shown.
  await search.fill(alpha.name);
  await all.uncheck();
  await expect(bar.getByText('1 selected, 1 not shown')).toBeVisible();
  await bar.getByRole('button', { name: 'Clear selection' }).click();
  await expect(bar).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  await search.fill(name);
  await expect(page.locator('tbody').getByRole('link')).toHaveCount(3);
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);

  await all.check();
  await expect(bar.getByText('3 selected')).toBeVisible();
  const to = bar.getByRole('combobox', { name: 'Move to' });
  await to.selectOption('applied');
  await expect(bar.getByText('already in Applied')).toBeVisible();
  await to.selectOption('coffeeChat');
  await expectAccessible(page);
  // Another officer gets to one of them first.
  await moveTo(lee, gamma, 'waitlisted');
  await bar.getByRole('button', { name: 'Move', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Move 3 applicants to Coffee Chat?',
  });
  await expect(dialog.getByRole('listitem')).toHaveText([
    `${alpha.name}, Applied`,
    `${beta.name}, Applied`,
    `${gamma.name}, Applied`,
  ]);
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Move 3 applicants' }).click();
  await expect(
    bar.getByText('2 applicants moved to Coffee Chat.'),
  ).toBeVisible();
  await expect(bar.getByText('Not moved:')).toContainText(
    `${gamma.name} (moved by another officer)`,
  );
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);

  const row = page.getByRole('row').filter({ hasText: alpha.name });
  await expect(row).toContainText('Coffee Chat');
  await expect(row).toContainText('Not released');
  await expect(
    page.getByRole('row').filter({ hasText: gamma.name }),
  ).toContainText('Waitlisted');
  expect(await isSent(alpha, '/status', 'invited to a coffee chat')).toBe(
    false,
  );
  await inPage(dana.context, async (one) => {
    await one.goto(`/review/${alpha.applicationId}`);
    await showReview(one);
    await expect(stage(one)).toHaveValue('coffeeChat');
  });

  await Promise.all([alpha, beta, gamma].map(({ context }) => context.close()));
  await page.close();
});

test('never undoes what another officer did to a selected applicant', async ({
  browser,
}) => {
  const name = unique('Yan ');
  const alpha = await apply(browser, `${name} Alpha`);
  const beta = await apply(browser, `${name} Beta`);
  const gamma = await apply(browser, `${name} Gamma`);
  const search = `#q=${encodeURIComponent(name)}`;
  const page = await open(dana, `/review?sort=name${search}`);
  const bar = page.getByRole('region', { name: 'Selected applicants' });
  const box = (one: Applicant) =>
    page.getByRole('checkbox', { name: `Select ${one.name}` });
  const row = (one: Applicant) =>
    page.getByRole('row').filter({ hasText: one.name });

  await page.getByRole('checkbox', { name: 'Select all shown' }).check();
  await bar.getByRole('combobox', { name: 'Move to' }).selectOption('rejected');
  await moveTo(lee, alpha, 'coffeeChat');
  await refresh(page);
  await expect(
    bar.getByText(`No longer selected: ${alpha.name}.`),
  ).toBeVisible();
  await expect(bar.getByText('2 selected')).toBeVisible();
  await expect(box(alpha)).not.toBeChecked();
  await expect(box(beta)).toBeChecked();

  // The dialog keeps what it showed, and the server skips what has changed.
  await bar.getByRole('button', { name: 'Move', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await moveTo(lee, beta, 'accepted');
  await refresh(page);
  await expect(row(beta)).toContainText('Accepted');
  await expect(dialog.getByRole('listitem')).toHaveText([
    `${beta.name}, Applied`,
    `${gamma.name}, Applied`,
  ]);
  await dialog.getByRole('button', { name: 'Move 2 applicants' }).click();
  await expect(
    bar.getByText('1 applicant moved to Not selected.'),
  ).toBeVisible();
  await expect(bar.getByText('Not moved:')).toContainText(
    `${beta.name} (moved by another officer)`,
  );
  await expect(bar.getByText('No longer selected')).toHaveCount(0);
  await expect(row(alpha)).toContainText('Coffee Chat');
  await expect(row(beta)).toContainText('Accepted');
  await expect(row(gamma)).toContainText('Not selected');

  // One whom a filter hides is dropped just the same.
  await page.goto(`/review?stage=coffeeChat${search}`);
  await box(alpha).check();
  await moveTo(lee, alpha, 'waitlisted');
  await refresh(page);
  await expect(page.getByText('No applicants match.')).toBeVisible();
  await expect(
    bar.getByText(`No longer selected: ${alpha.name}.`),
  ).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Move' })).toHaveCount(0);
  await bar.getByRole('button', { name: 'Dismiss' }).click();
  await expect(bar).toHaveCount(0);
  await expect(heading(page)).toBeFocused();

  await Promise.all([alpha, beta, gamma].map(({ context }) => context.close()));
  await page.close();
});

test('never sends the server a name that was searched for', async ({
  browser,
}) => {
  const name = unique('Quill');
  const people = [
    await apply(browser, `${name} Alpha`),
    await apply(browser, `${name} Beta`),
  ];
  await inPage(dana.context, async (page) => {
    await page.goto(`/review/${people[0]?.applicationId}`);
    await showReview(page);
    await score(page, 2).check({ force: true });
    await expect(saved(page)).toBeVisible();
  });

  const page = await open(admin, '/review');
  const sent: string[] = [];
  page.on('request', (request) => {
    // A browser shows the whole address here, and sends it up to the `#`.
    const [address] = request.url().split('#');
    const headers = JSON.stringify(request.headers());
    sent.push([address, headers, request.postData()].join('\n'));
  });
  const box = page.getByLabel('Search by name or email');
  const names = page.locator('tbody').getByRole('link');
  const both = [`${name} Beta`, `${name} Alpha`];
  await box.fill(name);
  await expect(names).toHaveText(both);
  await expect(page).toHaveURL(`${PORTAL.open}/review#q=${name}`);
  await page.getByRole('link', { name: 'Show all averages' }).click();
  await expect(page).toHaveURL(/averages=shown#q=/);
  await expect(names).toHaveText(both);

  // Through an applicant's page, with everything there that asks the server.
  await names.last().click();
  await expect(heading(page)).toHaveText(`${name} Alpha`);
  await expect(page.getByText('2 of 2')).toBeAttached();
  await showReview(page);
  await page.getByRole('link', { name: 'Show other reviews' }).click();
  await expect(page.getByText('Average 2.0 from 1 score')).toBeVisible();
  await score(page, 4).check({ force: true });
  await expect(page.getByText('Average 3.0 from 2 scores')).toBeVisible();
  await stage(page).selectOption('coffeeChat');
  await expect(page.getByText('Not visible to the applicant')).toBeVisible();
  await page.getByRole('button', { name: 'Coffee chat' }).click();
  await page.reload();
  await expect(page.getByText('2 of 2')).toBeAttached();
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(`${name} Beta`);
  await expect(page.getByText('1 of 2')).toBeAttached();

  // Back, a reload and the arrow all lead to the same search.
  await page.goBack();
  await expect(heading(page)).toHaveText(`${name} Alpha`);
  await page.getByRole('link', { name: 'All applicants' }).click();
  await expect(box).toHaveValue(name);
  await expect(names).toHaveText(both);
  await page.reload();
  await expect(box).toHaveValue(name);
  await expect(names).toHaveText(both);
  // A link to the list by itself starts anew.
  await page.getByRole('link', { name: 'Applicants', exact: true }).click();
  await expect(box).toHaveValue('');
  await page.goBack();
  await expect(box).toHaveValue(name);

  expect(sent.length).toBeGreaterThan(10);
  expect(sent.filter((text) => text.includes(name))).toEqual([]);

  await Promise.all(people.map(({ context }) => context.close()));
  await page.close();
});

test('tells applicants nothing until an admin releases it', async ({
  browser,
}) => {
  const name = unique('Max ');
  const people = [
    await apply(browser, `${name} One`),
    await apply(browser, `${name} Two`),
    await apply(browser, `${name} Three`),
  ];
  const [one, two, three] = people as [Applicant, Applicant, Applicant];
  const move = async (person: Person, whom: Applicant, to: string) => {
    const page = await open(person, `/review/${whom.applicationId}`);
    await showReview(page);
    await stage(page).selectOption(to);
    await expect(page.getByText('Not visible to the applicant')).toBeVisible();
    await expect(page.getByText('The applicant sees “Applied”')).toBeVisible();
    await page.close();
  };
  const status = await open(one, '/status');
  const main = status.getByRole('main');
  await expect(main).toContainText('Your application is under review');
  const before = await main.innerText();
  // The list of steps names every stage, so a leak would be one mention more.
  const mentions = async () =>
    (await htmlOf(one, '/status')).split('finalRound').length;
  const mentionsBefore = await mentions();
  await move(dana, one, 'finalRound');
  await move(dana, two, 'rejected');
  await move(dana, three, 'finalRound');

  const invited = 'You are invited to interview';
  await status.reload();
  await expect(main).toHaveText(before, { useInnerText: true });
  expect(await isSent(one, '/status', invited)).toBe(false);
  expect(await isSent(one, '/status', dana.name)).toBe(false);
  expect(await mentions()).toBe(mentionsBefore);
  await status.close();

  const page = await open(admin, '/review/release');
  await expect(page.getByText(invited)).toBeVisible();
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
  const releaseButton = page.getByRole('button', {
    name: 'Review and release',
  });
  await expect(releaseButton).toBeDisabled();
  for (const { email } of people) {
    await page.getByRole('checkbox', { name: email }).check();
  }
  await releaseButton.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Release 3 decisions?');
  await expect(dialog).toContainText('Interview: 2 applicants');
  await expect(dialog).toContainText('Not selected: 1 applicant');

  // The same request from a reviewer is refused.
  let recorded: { headers: Record<string, string>; body: string } | undefined;
  await page.route('**/review/release', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    recorded = {
      headers: await request.allHeaders(),
      body: request.postData() ?? '',
    };
    return route.abort();
  });
  await dialog.getByRole('button', { name: 'Release 3 decisions' }).click();
  await expect(
    page.getByText('The release could not be confirmed.'),
  ).toBeVisible();
  await page.unroute('**/review/release');
  const replay = await dana.context.request.post('/review/release', {
    headers: {
      origin: PORTAL.open,
      'next-action': recorded?.headers['next-action'] ?? '',
      'content-type': recorded?.headers['content-type'] ?? '',
      accept: 'text/x-component',
    },
    data: recorded?.body,
  });
  expect(replay.status()).toBe(404);
  expect(await isSent(one, '/status', invited)).toBe(false);

  // Another officer changes their mind while the admin has the page open.
  await move(dana, three, 'waitlisted');
  await releaseButton.click();
  await dialog.getByRole('button', { name: 'Release 3 decisions' }).click();
  await expect(page.getByText('Released to 2 applicants.')).toBeVisible();
  await expect(page.getByText('Not released:')).toContainText(
    `${three.name} (moved by another officer)`,
  );

  expect(await isSent(one, '/status', invited)).toBe(true);
  expect(await isSent(two, '/status', 'unable to offer you')).toBe(true);
  expect(await isSent(three, '/status', 'on the waitlist')).toBe(false);

  // The local server has no mail service, and the list says so.
  await page.goto('/review');
  await expect(
    page.getByText(/^Email is not set up\. \d+ emails? not sent\.$/),
  ).toBeVisible();
  await Promise.all(people.map(({ context }) => context.close()));
  await page.close();
});

test('releases only the decisions that were selected and shown', async ({
  browser,
}) => {
  const name = unique('Uma ');
  const one = await apply(browser, `${name} One`);
  const two = await apply(browser, `${name} Two`);
  await moveTo(dana, one, 'finalRound');
  await moveTo(dana, two, 'finalRound');

  const page = await open(admin, '/review/release');
  const box = ({ email }: Applicant) =>
    page.getByRole('checkbox', { name: email });
  await box(one).check();
  await box(two).check();
  await moveTo(dana, two, 'rejected');
  await refresh(page);
  await expect(
    page.getByText(`No longer selected: ${two.name}.`),
  ).toBeVisible();
  await expect(box(two)).not.toBeChecked();
  await expect(box(one)).toBeChecked();
  await expect(page.getByText('1 selected')).toBeVisible();

  // The dialog keeps what it showed, and the server skips what has changed.
  await page.getByRole('button', { name: 'Review and release' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Interview: 1 applicant');
  await moveTo(dana, one, 'accepted');
  await refresh(page);
  await expect(
    page.getByText(`No longer selected: ${one.name}.`),
  ).toBeVisible();
  await expect(dialog).toContainText('Interview: 1 applicant');
  await expect(dialog).not.toContainText('Accepted');
  await dialog.getByRole('button', { name: 'Release 1 decision' }).click();
  await expect(page.getByText('No decisions were released.')).toBeVisible();
  await expect(page.getByText('Not released:')).toContainText(
    `${one.name} (moved by another officer)`,
  );

  await one.context.close();
  await two.context.close();
  await page.close();
});

test('manages officers and explains every refusal', async ({ browser }) => {
  const page = await open(admin, '/review/officers');
  await expect(
    page.getByText('must sign in with this Google account'),
  ).toBeVisible();
  const email = page.getByLabel('Google account email');
  const add = page.getByRole('button', { name: 'Add officer' });

  await email.fill('not an email');
  await add.click();
  await expect(page.getByText('Enter a complete email address')).toBeVisible();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await email.fill(dana.email.toUpperCase());
  await add.click();
  await expect(page.getByText('already on the list')).toBeVisible();
  await email.fill(ADMIN_EMAIL);
  await add.click();
  await expect(page.getByText('already on the list')).toBeVisible();

  const temp = await signIn(browser, unique('Temp '));
  await email.fill(temp.email);
  await page.getByLabel('Name').fill(temp.name);
  await add.click();
  await expect(page.getByText(`Added ${temp.email}`)).toBeVisible();
  await expect(email).toHaveValue('');
  expect((await temp.context.request.get('/review')).status()).toBe(200);
  expect((await temp.context.request.get('/review/officers')).status()).toBe(
    404,
  );

  await page.getByRole('button', { name: `Make admin: ${temp.name}` }).click();
  await expect(page.getByText(`${temp.name} is now an admin.`)).toBeVisible();
  const theirs = await open(temp, '/review/officers');
  await expect(
    theirs.getByText('Another admin can change your role'),
  ).toBeVisible();

  // Two admins remove the same person.
  const remove = async (on: Page, name: string) => {
    await on.getByRole('button', { name: `Remove ${name}` }).click();
    await on
      .getByRole('dialog')
      .getByRole('button', { name: 'Remove' })
      .click();
  };
  const gone = `${unique('gone')}@example.com`;
  await email.fill(gone);
  await add.click();
  await expect(page.getByText(`Added ${gone}`)).toBeVisible();
  await theirs.reload();
  await remove(page, gone);
  await expect(page.getByText(`Removed ${gone}.`)).toBeVisible();
  await remove(theirs, gone);
  await expect(theirs.getByText('no longer on the list')).toBeVisible();

  await remove(page, temp.name);
  await expect(page.getByText(`Removed ${temp.name}.`)).toBeVisible();
  expect((await temp.context.request.get('/review')).status()).toBe(404);

  await temp.context.close();
  await page.close();
});

test('has no accessibility errors and fits a small phone', async ({
  browser,
}) => {
  const applicant = await apply(
    browser,
    `${unique('Maximiliana ')} Konstantinopoulou-Featherstonehaugh de la Cruz`,
  );
  const page = await open(admin, `/review/${applicant.applicationId}`);
  await showReview(page);
  await stage(page).selectOption('accepted');
  await expect(page.getByText('Not visible to the applicant')).toBeVisible();

  const check = async (name: string) => {
    await test.step(name, () => expectAccessible(page));
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, name).toBeLessThanOrEqual(0);
  };

  for (const width of [320, 375, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/review/${applicant.applicationId}`);
    await check(`answers ${width}`);
    await showReview(page);
    await page.getByText('Activity', { exact: true }).click();
    await check(`review ${width}`);
    await page.goto(`/review#q=${applicant.email}`);
    await check(`list ${width}`);
    await page.goto('/review/release');
    await page.getByRole('checkbox', { name: applicant.email }).check();
    await check(`release ${width}`);
    await page.getByRole('button', { name: 'Review and release' }).click();
    await check(`confirm ${width}`);
    await page.goto('/review/officers');
    await check(`officers ${width}`);
  }
  await applicant.context.close();
  await page.close();
});
