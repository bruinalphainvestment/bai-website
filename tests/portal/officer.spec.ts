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
  SAMPLE_ANSWERS,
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
  const { request } = person.context;
  const headers = { origin: PORTAL.open };
  const upload = await request.post('/api/portal/files', {
    headers,
    multipart: {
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
  const resubmit = async (version: number) => {
    const response = await request.post('/form/submit', {
      headers,
      data: {
        account: person.id,
        version,
        answers: { ...SAMPLE_ANSWERS, name, resume: file.id },
      },
    });
    return (await response.json()) as {
      ok: boolean;
      application: { version: number };
    };
  };
  // A wrong version is refused with the right one.
  const { application } = await resubmit(999_999);
  const { ok } = await resubmit(application.version);
  expect(ok, 'resubmitted with a Word resume').toBe(true);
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
  page.on('pageerror', (error) => pageErrors.push(error.message));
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
  const button = page.getByRole('button', { name: /^My review/ });
  if (await button.isVisible()) await button.click();
}

const notes = (page: Page) => page.getByLabel('Notes');
const score = (page: Page, value: number) =>
  page.getByRole('radio', { name: String(value), exact: true });
const saved = (page: Page) => page.getByText(/^Saved at/);
const stage = (page: Page) => page.getByRole('combobox', { name: 'Stage' });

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
        notes: '',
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
  expect(
    (await dana.context.request.get('/review/not-an-application')).status(),
  ).toBe(404);
  const page = await open(dana, `/review?q=${applicant.email}`);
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
        data: { account: both.id, round: 'application', score: 5, notes: '' },
      },
    );
    return response.status();
  };
  const other = await apply(browser, unique('Jo '));
  expect(await save(other)).toBe(200);
  expect(await save(both)).toBe(400);

  const page = await open(both, '/review');
  await expect(
    page.getByText('Your own application is not shown to you here.'),
  ).toBeVisible();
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
  await expect(page.getByText('No answer')).toBeVisible();
  const link = page.getByRole('link', { name: 'linkedin.com/in/bea' });
  await expect(link).toHaveAttribute('href', 'https://linkedin.com/in/bea');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);

  const word = await applyWithWord(browser, unique('Cal '));
  await page.goto(`/review/${word.applicationId}`);
  await expect(page.getByText('The resume is a Word file')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);

  await Promise.all([applicant, word].map(({ context }) => context.close()));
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
  await notes(first).fill(`${secret} from Dana`);
  await score(first, 2).check({ force: true });
  await expect(saved(first)).toBeVisible();

  for (const url of [path, `${path}?reveal=application&averages=shown`]) {
    const html = (await htmlOf(lee, url)).replaceAll('\\"', '"');
    expect(html.includes('1 officer')).toBe(true);
    for (const hidden of [secret, '2 of 5', '"score":2']) {
      expect(html.includes(hidden), hidden).toBe(false);
    }
  }
  const list = await open(lee, `/review?q=${applicant.email}&averages=shown`);
  const row = list.getByRole('row').filter({ hasText: applicant.name });
  await expect(row).toContainText('Hidden');
  await expect(row).not.toContainText('2.0');

  const second = await open(lee, path);
  await showReview(second);
  await notes(second).fill('Mine first');
  await expect(saved(second)).toBeVisible();
  await expect(second.getByText(secret)).toHaveCount(0);
  await score(second, 5).check({ force: true });
  await expect(second.getByText(`${secret} from Dana`)).toBeVisible();
  await expect(second.getByText('Average 3.5 from 2 scores')).toBeVisible();

  // An admin can look first, on purpose.
  expect(await isSent(admin, path, secret)).toBe(false);
  const third = await open(admin, path);
  await showReview(third);
  await third.getByRole('link', { name: 'Show me now' }).click();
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
  const list = `?q=${encodeURIComponent(name)}&sort=name`;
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
  await page.getByRole('link', { name: 'Next applicant' }).click();
  await expect(page.getByText('is not saved yet')).toBeVisible();
  await page.getByRole('link', { name: 'Open it' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(one.name);
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed offline');
  await page.unroute('**/my-review');
  await page.getByRole('button', { name: 'Save now' }).click();
  await expect(saved(page)).toBeVisible();
  expect(
    await isSent(dana, `/review/${one.applicationId}`, 'Typed offline'),
  ).toBe(true);

  // Nothing an officer writes ends up in the address.
  expect(page.url()).not.toContain('Typed');
  await Promise.all([one, two].map(({ context }) => context.close()));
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
  await expect(page.getByText('Someone else is signed in now')).toBeVisible();
  expect(
    await isSent(dana, `/review/${applicant.applicationId}`, 'Lee wrote this'),
  ).toBe(false);
  await applicant.context.close();
  await other.context.close();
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
    `/review?q=${encodeURIComponent(name)}&sort=name&todo=application`,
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

test('keeps the list’s filters in the address', async ({ browser }) => {
  const name = unique('Kit ');
  const people = [
    await apply(browser, `${name} Alpha`),
    await apply(browser, `${name} Beta`),
  ];
  const mover = await open(dana, `/review/${people[1]?.applicationId}`);
  await showReview(mover);
  await stage(mover).selectOption('coffeeChat');
  await expect(mover.getByText('can’t see this yet')).toBeVisible();

  const page = await open(dana, '/review');
  const names = () => page.locator('tbody').getByRole('link');
  await page.getByLabel('Search by name or email').fill(name);
  await expect(names()).toHaveText([`${name} Beta`, `${name} Alpha`]);
  await expect(page).toHaveURL(/q=Kit/);

  const width = page.viewportSize()?.width ?? 0;
  if (width >= 1024) {
    await page.getByRole('button', { name: 'Name' }).click();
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
    await expect(page.getByText('can’t see this yet')).toBeVisible();
    await expect(page.getByText('They still see “Applied”')).toBeVisible();
    await page.close();
  };
  const status = await open(one, '/status');
  const main = status.getByRole('main');
  await expect(main).toContainText('We have your application');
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
  await expect(dialog).toContainText('Release to 3 people?');
  await expect(dialog).toContainText('2 people see “Interview”');
  await expect(dialog).toContainText('1 person sees “Not selected”');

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
    page.getByText('We could not confirm the release'),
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
  await expect(page.getByText('Released to 2 people.')).toBeVisible();
  await expect(page.getByText('changed since you looked')).toBeVisible();
  await expect(page.getByText('1 person was skipped')).toBeVisible();

  expect(await isSent(one, '/status', invited)).toBe(true);
  expect(await isSent(two, '/status', 'not able to offer you')).toBe(true);
  expect(await isSent(three, '/status', 'on the waitlist')).toBe(false);

  // The local server has no mail service, and the list says so.
  await page.goto('/review');
  await expect(page.getByText(/haven’t been emailed/)).toBeVisible();

  await Promise.all(people.map(({ context }) => context.close()));
  await page.close();
});

test('manages officers and explains every refusal', async ({ browser }) => {
  const page = await open(admin, '/review/officers');
  await expect(page.getByText('exactly this Google account')).toBeVisible();
  const email = page.getByLabel('Google account email');
  const add = page.getByRole('button', { name: 'Add officer' });

  await email.fill('not an email');
  await add.click();
  await expect(page.getByText('Enter a full email address')).toBeVisible();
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
    theirs.getByText('Another admin can change your role.'),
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
  await expect(page.getByText('can’t see this yet')).toBeVisible();

  const check = async (name: string) => {
    await test.step(name, () => expectAccessible(page));
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, name).toBeLessThanOrEqual(0);
  };

  for (const width of [320, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/review/${applicant.applicationId}`);
    await check(`answers ${width}`);
    await showReview(page);
    await check(`review ${width}`);
    await page.goto(`/review?q=${applicant.email}`);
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
