import { randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import type { Question } from '../../lib/portal/types';
import {
  expectAccessible,
  fillApplication,
  moveStage,
  PORTAL,
  type Person,
  releaseStage,
  remoteApplication,
  samplePdf,
  signIn,
  signInAsAdmin,
  submitApplication,
  words,
} from './helpers';

const saveStatus = (page: Page) => page.locator('.ap-save:visible');
const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name });
const continueButton = (page: Page) =>
  page.getByRole('button', { name: 'Continue', exact: true });
const nameField = (page: Page) => page.getByLabel('First and Last Name');

async function expectSaved(page: Page): Promise<void> {
  await expect(saveStatus(page)).toHaveText('Saved');
}

/** Types, and waits until the server has it. */
async function answerName(page: Page, name: string): Promise<void> {
  const saved = page.waitForResponse('**/form/save');
  await nameField(page).fill(name);
  await saved;
  await expectSaved(page);
}

/** The sections, whether they are beside the form or behind a button. */
async function openSection(page: Page, name: string | RegExp): Promise<void> {
  const toggle = page.getByRole('button', { name: /^(Step \d|All sections)/ });
  if (await toggle.isVisible()) await toggle.click();
  await page
    .getByRole('navigation', { name: 'Application sections' })
    .getByRole('button', { name })
    .click();
}

async function openAccountMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Account menu/ }).click();
}

/** Leaves the form by a link, so that Back shows it as it was first loaded. */
async function goToStatus(page: Page): Promise<void> {
  const link = page.getByRole('link', { name: 'Status', exact: true });
  if (!(await link.isVisible())) await openAccountMenu(page);
  await link.click();
  await expect(page).toHaveURL('/status');
}

/**
 * Opens the form with one question changed, as an officer could in Sanity. It
 * is reached by a link, because the sample form itself can't change.
 */
async function openFormWith(
  page: Page,
  key: string,
  changes: Partial<Question>,
): Promise<void> {
  await page.route(
    (url) => url.pathname === '/form' && url.searchParams.has('_rsc'),
    async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      let count = 0;
      const changed = body.replace(
        new RegExp(`\\{"key":"${key}","type":(?:[^{}]|\\{[^{}]*\\})*\\}`, 'g'),
        (json) => {
          count += 1;
          return JSON.stringify({ ...(JSON.parse(json) as Question), ...changes });
        },
      );
      expect(count, `${key} found`).toBeGreaterThan(0);
      await route.fulfill({ response, body: changed });
    },
  );
  await page.goto('/');
  await page.getByRole('link', { name: 'Start application' }).click();
  await expect(heading(page, 'About You')).toBeVisible();
}

const errors: string[] = [];
test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => {
  expect(errors.splice(0)).toEqual([]);
});

test('applies from start to finish, then edits and resubmits', async ({
  page,
}) => {
  await signIn(page, 'Riley Park');
  await page.goto('/');
  await page.getByRole('link', { name: 'Start application' }).click();

  await expect(heading(page, 'About You')).toBeVisible();
  await nameField(page).fill('Riley Park');
  await page.getByLabel('What is your UCLA email?').fill('riley@g.ucla.edu');
  await page.getByRole('radio', { name: 'Sophomore' }).check();
  await page.getByLabel(/What are your major/).fill('Economics');
  await page.getByLabel('Upload your resume').setInputFiles(samplePdf());
  await expect(page.getByText('resume.pdf').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /^Open/ })).toBeVisible();
  await continueButton(page).click();

  await expect(heading(page, 'Commitment and Committees')).toBeFocused();
  await page.getByRole('radio', { name: 'Yes' }).check();
  for (const committee of [
    'Consulting',
    'Trading',
    'Wealth Management',
    'Investment Banking',
  ]) {
    await page.getByRole('button', { name: `Rank ${committee} next` }).click();
  }
  await continueButton(page).click();

  await expect(heading(page, 'Getting to Know You')).toBeVisible();
  await page.getByLabel(/one food/).fill('Dumplings');
  await page.getByRole('radio', { name: '8', exact: true }).check();
  await page.getByLabel(/a problem that you solved/).fill(words(120));
  await page.getByLabel(/most creative thing/).fill(words(60));
  await continueButton(page).click();

  await expect(heading(page, 'Anything Else')).toBeVisible();
  await continueButton(page).click();

  await expect(heading(page, 'Review your application')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Consulting' }))
    .toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Submit application' }).click();

  await expect(heading(page, 'Application received')).toBeFocused();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'View application status' }).click();
  await expect(page).toHaveURL('/status');
  await expect(heading(page, 'Your application is under review')).toBeVisible();

  // Back to the form, which first loaded before anything was typed.
  await page.goBack();
  await expect(page).toHaveURL('/form?step=done');
  await expect(heading(page, 'Application received')).toBeVisible();
  await expectSaved(page);
  await openSection(page, /About You/);
  await expect(nameField(page)).toHaveValue('Riley Park');
  await page.goto('/status');

  await page.getByText('Submitted application').click();
  await expect(page.getByText('Dumplings')).toBeVisible();
  await expect(page.getByRole('link', { name: 'resume.pdf' })).toBeVisible();

  // Changing it doesn't change what was submitted, and the page says so.
  await page.getByRole('link', { name: 'Edit application' }).click();
  await page.getByRole('button', { name: 'Edit About You' }).click();
  await answerName(page, 'Riley J. Park');
  await expect(
    page.getByText('You have unsubmitted changes.'),
  ).toBeVisible();
  await page.goto('/status');
  await page.getByText('Submitted application').click();
  await expect(page.getByText('Riley Park', { exact: true }).last())
    .toBeVisible();
  await expect(page.getByText('Riley J. Park')).toHaveCount(0);

  await page.getByRole('link', { name: 'Review and resubmit' }).click();
  await page.getByRole('button', { name: 'Resubmit application' }).click();
  await expect(heading(page, 'Application received')).toBeVisible();
  await page.goto('/status');
  await page.getByText('Submitted application').click();
  await expect(page.getByText('Riley J. Park')).toBeVisible();
});

test('keeps answers and the place in the form after a reload', async ({
  page,
}) => {
  await signIn(page, 'Sam Ortiz');
  await page.goto('/form');
  await answerName(page, 'Sam Ortiz');
  await openSection(page, /Getting to Know You/);
  await page.getByLabel(/one food/).fill('Tacos');
  await expect(saveStatus(page)).toHaveText('Saving');
  await expectSaved(page);

  await page.reload();
  await expect(page.getByLabel(/one food/)).toHaveValue('Tacos');
  await page.goBack();
  await expect(nameField(page)).toHaveValue('Sam Ortiz');

  await page.goto('/');
  await expect(page.getByText(/You have answered 2 of \d+ questions/))
    .toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Continue application' }),
  ).toBeVisible();
});

test('shows nothing older than it knows after going Back', async ({ page }) => {
  const person = await signIn(page, 'Bea Lindqvist');
  await page.goto('/');
  await page.getByRole('link', { name: 'Start application' }).click();
  await answerName(page, 'Bea Lindqvist');
  await goToStatus(page);

  // It shows what this browser saved, and says nothing about the server yet.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/form/latest', async (route) => {
    await held;
    await route.continue();
  });
  // Meanwhile it was submitted on another device.
  const other = await fillApplication(page, person, { name: 'On my phone' });
  await other.submit();
  await page.goBack();
  await expect(nameField(page)).toHaveValue('Bea Lindqvist');
  await expect(saveStatus(page)).toHaveText('Checking');

  release();
  await expectSaved(page);
  await expect(nameField(page)).toHaveValue('On my phone');
  await expect(page.getByText(/You submitted this application/)).toBeVisible();
});

test('submits by itself when only its own save got in the way', async ({
  page,
}) => {
  const person = await signIn(page, 'Tomas Weil');
  await fillApplication(page, person);
  await page.goto('/form?step=1');
  await expectSaved(page);
  // The save arrives, but this page never hears that it did.
  await page.route('**/form/save', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await nameField(page).fill('Tomas B. Weil');
  await expect(saveStatus(page)).toContainText('retrying');
  await openSection(page, 'Review and submit');
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect(heading(page, 'Application received')).toBeVisible();
  await page.goto('/status');
  await page.getByText('Submitted application').click();
  await expect(page.getByText('Tomas B. Weil')).toBeVisible();
});

test('says that it isn’t submitted when another tab got in the way', async ({
  page,
}) => {
  const person = await signIn(page, 'Farah Aziz');
  const other = await fillApplication(page, person);
  await page.goto('/form?step=review');
  await expectSaved(page);
  const submit = page.getByRole('button', { name: 'Submit application' });

  await other.save({ majors: 'Mathematics' });
  await submit.click();
  await expect(
    page.getByText(/^Not submitted\. Changes from another tab or device/),
  ).toBeVisible();
  await expect(submit).toHaveAccessibleDescription(/^Not submitted\./);
  await expect(page.getByText('Mathematics')).toBeVisible();
  await expectAccessible(page);

  // Now the same answer is different on both sides.
  await openSection(page, /About You/);
  await page.route('**/form/save', (route) => route.abort());
  await nameField(page).fill('Typed here');
  await other.save({ name: 'Typed there' });
  await openSection(page, 'Review and submit');
  await submit.click();
  const dialog = page.getByRole('dialog', { name: /1 answer was changed in two places/ });
  await dialog.getByRole('button', { name: 'Keep selected answer' }).click();
  await expect(
    page.getByText(/^Not submitted\. Review the answers you kept/),
  ).toBeVisible();
  await expect(submit).toBeFocused();

  await submit.click();
  await expect(heading(page, 'Application received')).toBeVisible();
});

test('keeps what was typed and uploaded while submitting', async ({ page }) => {
  const person = await signIn(page, 'Jonas Eide');
  await fillApplication(page, person);
  await page.goto('/form?step=review');
  await expectSaved(page);

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/form/submit', async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Submit application' }).click();
  await openSection(page, /About You/);
  await nameField(page).fill('Typed while submitting');
  await page
    .getByLabel('Replace resume.pdf')
    .setInputFiles(samplePdf('newer.pdf'));
  await expect(page.getByRole('link', { name: /Open newer.pdf/ })).toBeVisible();

  const saved = page.waitForResponse('**/form/save');
  release();
  await expect(heading(page, 'Application received')).toBeVisible();
  await expect(
    page.getByText('You have unsubmitted changes.'),
  ).toBeVisible();
  await saved;
  await expectSaved(page);
  await page.goto('/form?step=1');
  await expect(nameField(page)).toHaveValue('Typed while submitting');
  await expect(page.getByRole('link', { name: /Open newer.pdf/ })).toBeVisible();
});

test('says what is missing, beside the question and before submitting', async ({
  page,
}) => {
  await signIn(page, 'Noor Haddad');
  await page.goto('/form');
  const email = page.getByLabel('What is your UCLA email?');
  await email.fill('noor');
  await email.blur();
  await expect(page.getByText(/Enter a full email address/)).toBeVisible();
  await expect(email).toHaveAttribute('aria-invalid', 'true');

  await continueButton(page).click();
  await expect(nameField(page)).toBeFocused();
  await expect(nameField(page)).toHaveAccessibleDescription(
    'Answer this question.',
  );
  await expectAccessible(page);

  await nameField(page).fill('Noor Haddad');
  await expect(nameField(page)).not.toHaveAttribute('aria-invalid');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(heading(page, 'Commitment and Committees')).toBeVisible();

  await openSection(page, 'Review and submit');
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect(
    page.getByRole('heading', { name: /questions must be completed or corrected/ }),
  ).toBeFocused();
  await expectAccessible(page);
  await page
    .getByRole('button', { name: 'What are your major(s) / minor(s)?', exact: true })
    .click();
  await expect(page.getByLabel(/What are your major/)).toBeFocused();
});

test('counts words against both limits', async ({ page }) => {
  await signIn(page, 'Wes Ito');
  await page.goto('/form?step=3');
  const essay = page.getByLabel(/most creative thing/);
  await essay.fill(words(20));
  await expect(page.getByText('30 more words required')).toBeVisible();
  await essay.fill(words(150));
  await expect(page.getByText('150 of 150')).toBeVisible();
  await essay.fill(words(152));
  await expect(page.getByText('2 words over the limit')).toBeVisible();
  await essay.blur();
  await expect(
    page.getByText('Shorten this to 150 words or fewer. You have 152.'),
  ).toBeVisible();
});

test('ranks with the keyboard, and starts with nothing ranked', async ({
  page,
}) => {
  await signIn(page, 'Kai Lund');
  await page.goto('/form?step=2');
  const ranking = page.getByRole('list', { name: 'Your ranking' });
  await expect(ranking.getByRole('listitem')).toHaveCount(0);

  await page.getByRole('button', { name: 'Rank Trading next' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Rank Consulting next' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(ranking.getByRole('listitem')).toHaveText([
    /1\s*Trading/,
    /2\s*Consulting/,
  ]);

  const up = page.getByRole('button', { name: 'Move Consulting up' });
  await up.focus();
  await page.keyboard.press('Enter');
  await expect(ranking.getByRole('listitem')).toHaveText([
    /1\s*Consulting/,
    /2\s*Trading/,
  ]);
  await expect(up).toBeFocused();
  await expect(page.getByText('Consulting, 1 of 4')).toBeAttached();

  await continueButton(page).click();
  await expect(page.getByText('Rank all 4 options.')).toBeVisible();
  await expectAccessible(page);
});

test('ranks by dragging', async ({ page }) => {
  await signIn(page, 'Uma Rao');
  await page.goto('/form?step=2');
  const items = page
    .getByRole('list', { name: 'Your ranking' })
    .getByRole('listitem');

  /** The handle at the left of an item, dragged to the middle of another place. */
  async function drag(option: string, target: ReturnType<Page['locator']>) {
    const item = page.locator('.ap-rank-item', { hasText: option });
    await item.scrollIntoViewIfNeeded();
    const from = await item.locator('.ap-rank-grip').boundingBox();
    const to = await target.boundingBox();
    if (!from || !to) throw new Error('nothing to drag');
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    // As slowly as a hand: Safari's engine draws nothing during a burst of moves.
    const steps = 12;
    const start = from.y + from.height / 2;
    const distance = to.y + to.height / 2 - start;
    for (let step = 1; step <= steps; step += 1) {
      await page.mouse.move(x, start + (distance * step) / steps);
      await page.waitForTimeout(20);
    }
    await page.mouse.up();
  }

  await drag('Consulting', page.getByText('First choice'));
  await expect(items).toHaveText([/Consulting/]);
  await page.getByRole('button', { name: 'Rank Trading next' }).click();
  await expect(items).toHaveCount(2);
  await page.waitForTimeout(500);
  await drag('Trading', items.first());
  await expect(items).toHaveText([/1\s*Trading/, /2\s*Consulting/]);
  await expectSaved(page);
});

test('asks which answer to keep when two tabs changed the same one', async ({
  page,
  context,
}) => {
  await signIn(page, 'Ines Duarte');
  await page.goto('/form');
  await expect(heading(page, 'About You')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/form');

  await answerName(page, 'From the first tab');
  await page.getByLabel(/What are your major/).fill('Statistics');
  await expect(saveStatus(page)).toHaveText('Saving');
  await expectSaved(page);

  await nameField(other).fill('From the second tab');
  const dialog = other.getByRole('dialog', { name: /1 answer was changed in two places/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('From the first tab')).toBeVisible();
  await expect(dialog.getByText('From the second tab')).toBeVisible();
  await expect(saveStatus(other)).toHaveText('Not saved');
  await expectAccessible(other);
  // A page can refuse to close once. After that the browser closes it anyway.
  for (let press = 0; press < 4; press += 1) {
    await other.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
  }

  await dialog.getByRole('radio', { name: /Other tab or device/ }).check();
  await dialog.getByRole('button', { name: 'Keep selected answer' }).click();
  await expectSaved(other);
  await expect(nameField(other)).toHaveValue('From the first tab');
  // A change made in only one place needs no question.
  await expect(other.getByLabel(/What are your major/)).toHaveValue(
    'Statistics',
  );

  await nameField(page).fill('The first tab again');
  await expectSaved(page);
  await page.reload();
  await expect(nameField(page)).toHaveValue('The first tab again');
});

test('refuses a file it can’t use, and replaces and removes one it can', async ({
  page,
}) => {
  await signIn(page, 'Theo Blanc');
  await page.goto('/form');
  const upload = page.getByLabel('Upload your resume');
  await upload.setInputFiles({ ...samplePdf('notes.txt'), mimeType: 'text/plain' });
  await expect(page.getByText('Upload a PDF or Word (.docx) file.'))
    .toBeVisible();
  await upload.setInputFiles({
    ...samplePdf('big.pdf'),
    buffer: Buffer.alloc(4 * 1024 * 1024 + 1, 'x'),
  });
  await expect(page.getByText(/over 4 MB/)).toBeVisible();
  // The right name, but not really a PDF: only the server can tell.
  await upload.setInputFiles({
    ...samplePdf('fake.pdf'),
    buffer: Buffer.from('hello'),
  });
  await expect(page.getByText('Upload a PDF or Word (.docx) file.'))
    .toBeVisible();

  await upload.setInputFiles(samplePdf('first.pdf'));
  await expect(page.getByRole('link', { name: /Open first.pdf/ })).toBeVisible();
  await page.getByLabel('Replace first.pdf').setInputFiles(samplePdf('second.pdf'));
  const second = page.getByRole('link', { name: /Open second.pdf/ });
  await expect(second).toBeVisible();
  await expectSaved(page);
  await page.reload();
  await expect(second).toBeVisible();

  await page.getByRole('button', { name: /^Remove/ }).click();
  await expect(upload).toBeFocused();
  await expectSaved(page);
});

test('passes on whatever the server says about an upload', async ({ page }) => {
  await signIn(page, 'Ravi Menon');
  await page.goto('/form');
  await expectSaved(page);
  const message = 'We can’t take more files right now. Email the club for help.';
  // A status and a reason this page has never heard of.
  await page.route(
    '**/api/portal/files',
    (route) => route.fulfill({ status: 507, json: { error: message } }),
    { times: 1 },
  );
  const upload = page.getByLabel('Upload your resume');
  await upload.setInputFiles(samplePdf());
  await expect(page.getByText(message)).toBeVisible();
  await expect(upload).toHaveAccessibleDescription(new RegExp(message));
  await expectSaved(page);

  await upload.setInputFiles(samplePdf());
  await expect(page.getByRole('link', { name: /^Open/ })).toBeVisible();
  await expect(page.getByText(message)).toHaveCount(0);
});

test('keeps what was typed through a lost connection', async ({
  page,
  context,
}) => {
  await signIn(page, 'Ola Berg');
  await page.goto('/form');
  await expectSaved(page);
  await context.setOffline(true);
  await nameField(page).fill('Typed while offline');
  await expect(saveStatus(page)).toContainText('Not saved, retrying');
  await context.setOffline(false);
  await expectSaved(page);
  await page.reload();
  await expect(nameField(page)).toHaveValue('Typed while offline');
});

test('keeps what was typed when the session ends', async ({
  page,
  context,
}) => {
  const person = await signIn(page, 'Priya Nair');
  await page.goto('/form');
  await expect(heading(page, 'About You')).toBeVisible();
  await context.clearCookies();
  await nameField(page).fill('Typed after signing out');
  await expect(page.getByText(/You have been signed out/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible();
  await expect(nameField(page)).toHaveValue('Typed after signing out');
  await expectAccessible(page);

  // Someone else signs in here: they must not get these answers.
  await signIn(page, 'Another Person');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const wrongAccount = page.getByText(/signed in to a different account/);
  await expect(wrongAccount).toBeVisible();

  await signIn(page, person.name, { email: person.email });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expectSaved(page);
  await page.reload();
  await expect(nameField(page)).toHaveValue('Typed after signing out');

  // Nor a file.
  await expectSaved(page);
  await signIn(page, 'Another Person');
  await page.getByLabel('Upload your resume').setInputFiles(samplePdf());
  await expect(page.getByText(/This file was not uploaded/)).toBeVisible();
  await expect(wrongAccount).toBeVisible();
  await expect(saveStatus(page)).toHaveText('Saved');
});

/** From now on the server answers this person as it would after the deadline. */
async function closeApplications(page: Page, person: Person): Promise<void> {
  const refuse = async () => {
    const response = await page.request.post('/form/latest', {
      headers: { origin: PORTAL.open },
      data: { account: person.id },
    });
    return { ...((await response.json()) as object), isOpen: false, closesIn: -1 };
  };
  await page.route('**/form/latest', async (route) =>
    route.fulfill({ json: await refuse() }),
  );
  for (const path of ['**/form/save', '**/form/submit']) {
    await page.route(path, async (route) =>
      route.fulfill({
        json: { ...(await refuse()), ok: false, reason: 'closed' },
      }),
    );
  }
}

test('says so when applications close in the middle of an answer', async ({
  page,
}) => {
  const person = await signIn(page, 'Lena Voss');
  await page.goto('/form');
  await expectSaved(page);
  await closeApplications(page, person);
  await nameField(page).fill('Too late');
  await expect(page.getByText('Applications have closed.')).toBeVisible();
  await expect(page.getByText(/was not submitted in time/)).toBeVisible();
  await expect(saveStatus(page)).toHaveText('Not saved');
  await expect(nameField(page)).toHaveValue('Too late');

  // The page is told of the close with everything already saved.
  await page.unrouteAll({ behavior: 'wait' });
  const other = await signIn(page, 'Just In Time');
  await closeApplications(page, other);
  await page.goto('/form');
  await expect(page.getByText('Applications have closed.')).toBeVisible();
  await expectSaved(page);
});

test('never says “not submitted” about an application that was', async ({
  page,
}) => {
  const person = await signIn(page, 'Ines Rocha');
  await fillApplication(page, person);
  await page.goto('/form?step=review');
  await expectSaved(page);

  // It arrives, this page never hears so, and then applications close.
  const verdicts = page.getByText(/was not submitted in time|^Not submitted\./);
  await page.route('**/form/submit', async (route) => {
    await route.fetch();
    await closeApplications(page, person);
    await route.abort();
  });
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect(page.getByText('Applications have closed.')).toBeVisible();
  await expect(
    page.getByText(/^The version you submitted on .+ is final\./),
  ).toBeVisible();
  await expect(verdicts).toHaveCount(0);
  await expect(page.getByText(/submit again/)).toHaveCount(0);
  await expectSaved(page);
  await expectAccessible(page);
});

/**
 * This page is about older questions from now on. The server refuses for real.
 * Returns how often the page has written since.
 */
async function outdateForm(page: Page): Promise<() => number> {
  let writes = 0;
  for (const path of ['**/form/save', '**/form/submit']) {
    await page.route(path, async (route) => {
      writes += 1;
      const body = route.request().postDataJSON() as object;
      await route.continue({
        postData: JSON.stringify({ ...body, formId: 'an-older-form' }),
      });
    });
  }
  return () => writes;
}

test('offers a reload when the questions have changed', async ({ page }) => {
  await signIn(page, 'Gus Moreau');
  await page.goto('/form');
  await expectSaved(page);
  await outdateForm(page);
  await nameField(page).fill('Gus Moreau');
  await expect(page.getByText(/The form was updated/)).toBeVisible();
  await expect(saveStatus(page)).toHaveText('Not saved');
  await expectAccessible(page);
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByText(/The form was updated/)).toHaveCount(0);
  await expect(nameField(page)).toHaveValue('Gus Moreau');
  await expectSaved(page);
});

test('stops saving when a newer form has answers it can’t show', async ({
  page,
}) => {
  const person = await signIn(page, 'Rosa Klein');
  await page.goto('/form');
  await expectSaved(page);
  const other = await remoteApplication(page, person);
  await other.save({ name: 'From the newer form' });

  const writes = await outdateForm(page);
  const majors = page.getByLabel(/What are your major/);
  await majors.fill('History');
  await expect(page.getByText(/The form was updated/)).toBeVisible();
  await expect(saveStatus(page)).toHaveText('Not saved');
  await majors.fill('History and Economics');
  await majors.blur();
  await page.waitForTimeout(1500);
  expect(writes()).toBe(1);

  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(majors).toHaveValue('History and Economics');
  await expect(nameField(page)).toHaveValue('From the newer form');
  await expectSaved(page);
});

test('never writes to an application from another cycle or form', async ({
  page,
}) => {
  const person = await signIn(page, 'Otto Brandt');
  const application = await fillApplication(page, person);
  const send = async (path: string, data: object) => {
    const response = await page.request.post(`/form/${path}`, {
      headers: { origin: PORTAL.open },
      data: { account: person.id, ...data },
    });
    return (await response.json()) as object;
  };
  const latest = (await send('latest', {})) as {
    formId: string;
    application: { version: number };
  };
  const { formId } = latest;
  const { version } = latest.application;
  const answers = { name: 'From last quarter' };
  for (const path of ['save', 'submit']) {
    expect(
      await send(path, { application: randomUUID(), formId, version, answers }),
      path,
    ).toMatchObject({ ok: false, reason: 'missing' });
    expect(
      await send(path, {
        application: application.id,
        formId: 'an-older-form',
        version,
        answers,
      }),
      path,
    ).toMatchObject({
      ok: false,
      reason: 'formChanged',
      formId,
      application: { version, answers: { name: 'Otto Brandt' } },
    });
  }
  await application.submit();
  await page.goto('/status');
  await page.getByText('Submitted application').click();
  await expect(page.getByText('Otto Brandt').last()).toBeVisible();
});

test('clears an optional choice', async ({ page }) => {
  await signIn(page, 'Lou Marchetti');
  await openFormWith(page, 'ambition', { required: false });
  await openSection(page, /Getting to Know You/);
  const eight = page.getByRole('radio', { name: '8', exact: true });
  await expect(page.getByRole('button', { name: /^Clear answer/ })).toHaveCount(0);
  await eight.check();
  await expectSaved(page);
  await expectAccessible(page);

  await page.getByRole('button', { name: /^Clear answer/ }).click();
  await expect(eight).not.toBeChecked();
  await expect(page.getByRole('radio', { name: '1', exact: true })).toBeFocused();
  await expect(saveStatus(page)).toHaveText('Saving');
  await expectSaved(page);
  await page.reload();
  await expect(eight).toBeVisible();
  await expect(eight).not.toBeChecked();
});

test('clears an optional choice between words', async ({ page }) => {
  await signIn(page, 'Mio Tanaka');
  await openFormWith(page, 'grade', { required: false, allowOther: true });
  await page.getByRole('radio', { name: 'Other' }).check();
  await page.getByLabel(/^Other, for/).fill('Exchange student');
  await page.getByRole('button', { name: /^Clear answer/ }).click();
  await expect(page.getByLabel(/^Other, for/)).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Freshman' })).toBeFocused();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
});

test('leads to a blank “Other” when every other choice is off', async ({
  page,
}) => {
  await signIn(page, 'Zed Okafor');
  await openFormWith(page, 'grade', {
    type: 'multiChoice',
    allowOther: true,
    maxChoices: 2,
  });
  await nameField(page).fill('Zed Okafor');
  await page.getByLabel('What is your UCLA email?').fill('zed@g.ucla.edu');
  await page.getByRole('checkbox', { name: 'Junior' }).check();
  await page.getByRole('checkbox', { name: 'Other' }).check();
  await expect(page.getByRole('checkbox', { name: 'Freshman' })).toBeDisabled();

  await continueButton(page).click();
  const other = page.getByLabel(/^Other, for/);
  await expect(other).toBeFocused();
  await expect(other).toHaveAccessibleDescription(
    /Enter your answer for “Other”/,
  );
  await expectAccessible(page);
});

test('agrees everywhere about what still has to be resubmitted', async ({
  page,
}) => {
  const person = await signIn(page, 'Ada Fenn');
  await submitApplication(page, person);
  const other = await remoteApplication(page, person);
  // A space at the end changes nothing that submitting would.
  await other.save({ name: 'Ada Fenn ' });
  const changes = page.getByText('You have unsubmitted changes.');
  await page.goto('/status');
  await expect(heading(page, 'Your application is under review')).toBeVisible();
  await expect(changes).toHaveCount(0);
  await page.goto('/form?step=1');
  await expectSaved(page);
  await expect(page.getByText(/You submitted this application/)).toBeVisible();
  await expect(changes).toHaveCount(0);

  await other.save({ name: 'Ada B. Fenn' });
  await page.goto('/status');
  await expect(changes).toBeVisible();
  await page.goto('/form?step=1');
  await expect(changes).toBeVisible();
});

test('lets a submitted application be put back as it was', async ({ page }) => {
  const person = await signIn(page, 'Mei Tan');
  await submitApplication(page, person);
  await page.goto('/form?step=1');
  await answerName(page, 'A mistake');
  await page.getByRole('button', { name: 'Review and resubmit' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await page.getByRole('button', { name: 'Restore version' }).click();
  await expect(heading(page, 'Submitted application')).toBeVisible();
  await expect(page.getByText('Mei Tan').last()).toBeVisible();
  await expect(page.getByText('A mistake')).toHaveCount(0);
});

test('shows each stage only once it is released', async ({ page, browser }) => {
  const name = `Applicant ${randomUUID()}`;
  const person = await signIn(page, name);
  const { applicationId } = await submitApplication(page, person);
  // The stage control is behind a switch on a phone.
  const context = await browser.newContext({
    baseURL: PORTAL.open,
    viewport: { width: 1280, height: 800 },
  });
  const admin = await context.newPage();
  await signInAsAdmin(admin);

  await page.goto('/status');
  const here = page.locator('[aria-current="step"]');
  await expect(here).toContainText('Applied');
  await expectAccessible(page);

  // Moved by an officer but not released: nothing about it reaches the page.
  await moveStage(admin, applicationId, 'rejected');
  const html = await (await page.goto('/status'))!.text();
  expect(html).not.toContain('rejected');
  await expect(here).toContainText('Applied');

  for (const [stage, message] of [
    ['coffeeChat', 'You are invited to a coffee chat'],
    ['waitlisted', 'You are on the waitlist'],
    ['rejected', 'Your application was not selected'],
    ['accepted', 'Congratulations'],
  ] as const) {
    await releaseStage(admin, { applicationId, name }, stage);
    await page.goto('/');
    await expect(
      page.getByText('The status of your application has changed.'),
    ).toBeVisible();
    await page.getByRole('link', { name: 'View application status' }).click();
    await expect(heading(page, message)).toBeVisible();
    // A decision has no progress row and doesn't ask for edits.
    const undecided = stage === 'coffeeChat' ? 1 : 0;
    await expect(here).toHaveCount(undecided);
    await expect(
      page.getByRole('link', { name: 'Edit application' }),
    ).toHaveCount(undecided);
    await expectAccessible(page);
  }
  await context.close();
});

test('sends signed-out visitors to the landing page', async ({ page }) => {
  for (const path of ['/form', '/form?step=review', '/status']) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    await page.goto(path);
    await expect(page).toHaveURL('/');
  }
  for (const path of ['/form/save', '/form/submit']) {
    const response = await page.request.post(path, {
      headers: { origin: PORTAL.open },
      data: { account: 'someone', version: 0, answers: {} },
    });
    expect(response.status(), path).toBe(401);
    const elsewhere = await page.request.post(path, {
      headers: { origin: 'https://example.com' },
      data: { account: 'someone', version: 0, answers: {} },
    });
    expect(elsewhere.status(), path).toBe(403);
  }
});

test('signs out from the account menu', async ({ page }) => {
  await signIn(page, 'Dev Shah');
  await page.goto('/status');
  await expect(heading(page, 'You have not started an application')).toBeVisible();
  await expectAccessible(page);
  await openAccountMenu(page);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible();
});

test('saves an officer’s review when they sign out from another page', async ({
  page,
  browser,
}) => {
  const applicant = await signIn(page, 'Wren Castillo');
  const { applicationId } = await submitApplication(page, applicant);
  const context = await browser.newContext();
  const officer = await context.newPage();
  officer.on('dialog', (dialog) => void dialog.accept());
  await signInAsAdmin(officer);
  const openNotes = async () => {
    await officer.goto(`/review/${applicationId}`);
    const review = officer.getByRole('button', { name: /^Your review/ });
    if (await review.isVisible()) await review.click();
    return officer.getByLabel('Notes');
  };

  await officer.route('**/my-review', (route) => route.abort());
  await (await openNotes()).fill('Written before leaving');
  await expect(officer.getByText(/No connection/).first()).toBeVisible();
  await officer.goto('/status');
  await openAccountMenu(officer);
  const signOut = officer.getByRole('button', { name: 'Sign out', exact: true });
  await signOut.click();
  await expect(
    officer.getByText(/Some changes are not saved/),
  ).toBeVisible();
  await officer.getByRole('button', { name: 'Stay signed in' }).click();

  await officer.unroute('**/my-review');
  await openAccountMenu(officer);
  await signOut.click();
  await expect(
    officer.getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible();
  expect(
    await officer.evaluate(() =>
      Object.keys(sessionStorage).filter((key) => key.startsWith('bai-')),
    ),
  ).toEqual([]);
  await signInAsAdmin(officer);
  await expect(await openNotes()).toHaveValue('Written before leaving');
  await context.close();

  // Applicants never download the code for reviews, not even to sign out.
  const scripts: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().includes('.js')) {
      scripts.push(response.text().catch(() => ''));
    }
  });
  await page.goto('/status');
  await openAccountMenu(page);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible();
  const code = await Promise.all(scripts);
  expect(code.length).toBeGreaterThan(0);
  expect(code.some((text) => text.includes('/my-review'))).toBe(false);
});

test('saves before signing out, and leaves nothing behind', async ({
  page,
  browserName,
}) => {
  const prompts: string[] = [];
  page.on('dialog', (dialog) => {
    prompts.push(dialog.type());
    void dialog.accept();
  });
  const kept = () =>
    page.evaluate(() =>
      Object.keys(sessionStorage).filter((key) => key.startsWith('bai-')),
    );
  const signedOut = page.getByRole('button', { name: 'Continue with Google' });
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });

  const person = await signIn(page, 'Nell Farrow');
  await page.goto('/form');
  await expectSaved(page);
  await nameField(page).pressSequentially('Typed just before');
  await openAccountMenu(page);
  await signOut.click();
  await expect(signedOut).toBeVisible();
  expect(await kept()).toEqual([]);

  // Signing out fails: they are told, and nothing is lost.
  await signIn(page, person.name, { email: person.email });
  await page.goto('/form');
  await expect(nameField(page)).toHaveValue('Typed just before');
  await page.route('**/api/auth/sign-out', (route) => route.abort());
  await openAccountMenu(page);
  await signOut.click();
  await expect(page.getByText(/Sign-out failed/)).toBeVisible();
  await expect(nameField(page)).toHaveValue('Typed just before');
  await page.unroute('**/api/auth/sign-out');

  // Saving fails: they are asked first.
  await page.keyboard.press('Escape');
  await page.route('**/form/save', (route) => route.abort());
  await nameField(page).fill('Can’t be saved');
  await expect(saveStatus(page)).toContainText('retrying');
  expect(await kept()).toHaveLength(1);
  await openAccountMenu(page);
  await signOut.click();
  await expect(page.getByText(/Some changes are not saved/)).toBeVisible();
  const anyway = page.getByRole('button', { name: 'Sign out anyway' });
  await expect(anyway).toBeVisible();
  // Safari never focuses a button that is clicked.
  if (browserName !== 'webkit') await expect(anyway).toBeFocused();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(nameField(page)).toHaveValue('Can’t be saved');
  await openAccountMenu(page);
  await signOut.click();
  await page.getByRole('button', { name: 'Sign out anyway' }).click();
  await expect(signedOut).toBeVisible();
  expect(await kept()).toEqual([]);
  expect(prompts).toEqual([]);
});

test('saves what the form left behind when they sign out from another page', async ({
  page,
}) => {
  page.on('dialog', (dialog) => void dialog.accept());
  const person = await signIn(page, 'Yara Demir');
  await page.goto('/form');
  await expectSaved(page);
  await page.route('**/form/save', (route) => route.abort());
  await nameField(page).fill('Only in this tab');
  await expect(saveStatus(page)).toContainText('retrying');

  // A page that loads anew, without the form.
  await page.goto('/status');
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await openAccountMenu(page);
  await signOut.click();
  await expect(page.getByText(/Some changes are not saved/)).toBeVisible();
  await page.getByRole('button', { name: 'Stay signed in' }).click();

  await page.unrouteAll({ behavior: 'wait' });
  await openAccountMenu(page);
  await signOut.click();
  await expect(
    page.getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible();
  await signIn(page, person.name, { email: person.email });
  await page.goto('/form');
  await expect(nameField(page)).toHaveValue('Only in this tab');
});

test('saves the last words when the page goes away during a save', async ({
  page,
  context,
}) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await signIn(page, 'Kofi Mensah');
  await page.goto('/form');
  await expectSaved(page);
  // The first save arrives, and this page is still waiting to hear so.
  await page.route(
    '**/form/save',
    async (route) => {
      await route.fetch();
    },
    { times: 1 },
  );
  const sending = page.waitForRequest('**/form/save');
  await nameField(page).fill('Kofi');
  await sending;
  await nameField(page).fill('Kofi Mensah');
  await page.goto('about:blank');

  // Another tab, which has no copy of its own.
  const next = await context.newPage();
  await expect(async () => {
    await next.goto('/form');
    await expect(nameField(next)).toHaveValue('Kofi Mensah', { timeout: 500 });
  }).toPass();
});

test('leaves the address alone when they go elsewhere while submitting', async ({
  page,
}) => {
  const person = await signIn(page, 'Uma Lind');
  await fillApplication(page, person);
  await page.goto('/form?step=review');
  await expectSaved(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/form/submit', async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Submit application' }).click();
  await goToStatus(page);
  const answered = page.waitForResponse('**/form/submit');
  release();
  await answered;
  await page.waitForTimeout(300);
  await expect(page).toHaveURL('/status');
  await page.reload();
  await expect(heading(page, 'Your application is under review')).toBeVisible();
});

test('explains a failed sign-in in plain words', async ({ page }) => {
  // Next adds an alert of its own, which is empty.
  const alert = page.getByRole('alert').filter({ hasText: /./ });
  await page.goto('/?signin=failed&error=server_error');
  await expect(alert).toHaveText('Sign-in failed. Try again.');
  await page.goto('/?signin=failed&error=email_not_verified');
  await expect(alert).toContainText('Verify it with Google');
  await page.goto('/?signin=failed&error=account_not_linked');
  await expect(alert).toContainText('info@bruinalphainvestment.com');
});

test('shows when applications open, and when they have closed', async ({
  page,
}) => {
  await page.goto(PORTAL.open);
  await expect(page.getByText('Winter 2027 applications close')).toBeVisible();
  await expect(page.getByText(/Pacific time/)).toBeVisible();
  await expectAccessible(page);

  await page.goto(PORTAL.upcoming);
  await expect(page.getByText('Winter 2027 applications open')).toBeVisible();
  await expect(page.getByText('Applications are not yet open.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Continue with Google' }),
  ).toHaveCount(0);
  await expectAccessible(page);

  await page.goto(PORTAL.closed);
  await expect(page.getByText('Winter 2027 applications closed')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Sign in to view status' }),
  ).toBeVisible();
  await expect(
    page.getByText('Sign in with the Google account you used to apply.'),
  ).toBeVisible();
  await expectAccessible(page);
});

test('keeps the form shut before it opens and after it closes', async ({
  page,
}) => {
  await signIn(page, 'Early Bird', { origin: PORTAL.upcoming });
  await page.goto(`${PORTAL.upcoming}/form`);
  await expect(page).toHaveURL(`${PORTAL.upcoming}/`);

  await signIn(page, 'Late Comer', { origin: PORTAL.closed });
  await page.goto(`${PORTAL.closed}/form`);
  await expect(page).toHaveURL(`${PORTAL.closed}/status`);
  await expect(heading(page, 'No application on file')).toBeVisible();
});

test('is only findable at the landing page', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    PORTAL.open,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'index, follow',
  );

  await page
    .getByRole('main')
    .getByRole('link', { name: 'Privacy policy' })
    .click();
  await expect(heading(page, 'Privacy policy')).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  await expectAccessible(page);
});

test('fits a small phone', async ({ page }) => {
  const person = await signIn(page, 'Bartholomew Featherstonehaugh-Cholmondeley');
  await submitApplication(page, person);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of [
    '/',
    '/form?step=1',
    '/form?step=2',
    '/form?step=3',
    '/form?step=review',
    '/form?step=done',
    '/status',
    '/privacy',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Not innerWidth, which a phone widens to fit content that is too wide.
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(width, path).toBe(320);
  }
});
