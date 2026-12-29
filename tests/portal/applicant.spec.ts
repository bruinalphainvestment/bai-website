import { randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import {
  expectAccessible,
  moveStage,
  PORTAL,
  releaseStage,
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
  await page.getByRole('link', { name: 'Start your application' }).click();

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

  await expect(heading(page, 'Check your answers')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Consulting' }))
    .toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Submit application' }).click();

  await expect(heading(page, 'We have your application')).toBeFocused();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'See your status' }).click();
  await expect(page).toHaveURL('/status');
  await expect(heading(page, 'We have your application')).toBeVisible();
  await page.getByText('What you submitted').click();
  await expect(page.getByText('Dumplings')).toBeVisible();
  await expect(page.getByRole('link', { name: 'resume.pdf' })).toBeVisible();

  // Changing it doesn't change what was submitted, and the page says so.
  await page.getByRole('link', { name: 'Edit your application' }).click();
  await page.getByRole('button', { name: 'Edit About You' }).click();
  await answerName(page, 'Riley J. Park');
  await expect(
    page.getByText('You have changes you haven’t resubmitted.'),
  ).toBeVisible();
  await page.goto('/status');
  await page.getByText('What you submitted').click();
  await expect(page.getByText('Riley Park', { exact: true }).last())
    .toBeVisible();
  await expect(page.getByText('Riley J. Park')).toHaveCount(0);

  await page.getByRole('link', { name: 'Review and resubmit' }).click();
  await page.getByRole('button', { name: 'Resubmit application' }).click();
  await expect(heading(page, 'We have your application')).toBeVisible();
  await page.goto('/status');
  await page.getByText('What you submitted').click();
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
  await expect(page.getByText(/You’ve answered 2 of \d+ questions/))
    .toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Continue your application' }),
  ).toBeVisible();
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
    page.getByRole('heading', { name: /questions need your attention/ }),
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
  await expect(page.getByText('30 words to go')).toBeVisible();
  await essay.fill(words(150));
  await expect(page.getByText('150 of 150')).toBeVisible();
  await essay.fill(words(152));
  await expect(page.getByText('2 words over the limit')).toBeVisible();
  await essay.blur();
  await expect(
    page.getByText('Cut this to 150 words or fewer. You have 152.'),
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
  await expect(page.getByText('Rank all 4 choices.')).toBeVisible();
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
    await page.mouse.move(x, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
  }

  await drag('Consulting', page.getByText('Your first choice'));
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
  const dialog = other.getByRole('dialog', { name: /1 answer in two places/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('From the first tab')).toBeVisible();
  await expect(dialog.getByText('From the second tab')).toBeVisible();
  await expect(saveStatus(other)).toHaveText('Not saved');
  await expectAccessible(other);
  await other.keyboard.press('Escape');
  await expect(dialog).toBeVisible();

  await dialog.getByRole('radio', { name: /Saved from the other tab/ }).check();
  await dialog.getByRole('button', { name: 'Keep this answer' }).click();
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
  await expect(page.getByText('Upload a PDF or a Word (.docx) file.'))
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
  await expect(page.getByText('Upload a PDF or a Word (.docx) file.'))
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

test('keeps what was typed through a lost connection', async ({
  page,
  context,
}) => {
  await signIn(page, 'Ola Berg');
  await page.goto('/form');
  await expectSaved(page);
  await context.setOffline(true);
  await nameField(page).fill('Typed while offline');
  await expect(saveStatus(page)).toContainText('Not saved, trying again');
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
  await expect(page.getByText(/You’ve been signed out/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible();
  await expect(nameField(page)).toHaveValue('Typed after signing out');
  await expectAccessible(page);

  // Someone else signs in here: they must not get these answers.
  await signIn(page, 'Another Person');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText(/signed in to a different account/)).toBeVisible();

  await signIn(page, person.name, { email: person.email });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expectSaved(page);
  await page.reload();
  await expect(nameField(page)).toHaveValue('Typed after signing out');
});

test('says so when applications close in the middle of an answer', async ({
  page,
}) => {
  await signIn(page, 'Lena Voss');
  await page.route('**/form/save', (route) =>
    route.fulfill({ json: { ok: false, reason: 'closed' } }),
  );
  await page.goto('/form');
  await nameField(page).fill('Too late');
  await expect(page.getByText('Applications have closed.')).toBeVisible();
  await expect(page.getByText(/wasn’t submitted in time/)).toBeVisible();
  await expect(saveStatus(page)).toHaveText('Not saved');
  await expect(nameField(page)).toHaveValue('Too late');
});

test('offers a reload when the questions have changed', async ({ page }) => {
  await signIn(page, 'Gus Moreau');
  await page.route('**/form/save', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as object;
    await route.fulfill({ response, json: { ...body, formId: 'a-newer-form' } });
  });
  await page.goto('/form');
  await nameField(page).fill('Gus Moreau');
  await expect(page.getByText(/The club changed this form/)).toBeVisible();
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(nameField(page)).toHaveValue('Gus Moreau');
  await expect(page.getByText(/The club changed this form/)).toHaveCount(0);
});

test('lets a submitted application be put back as it was', async ({ page }) => {
  const person = await signIn(page, 'Mei Tan');
  await submitApplication(page, person);
  await page.goto('/form?step=1');
  await answerName(page, 'A mistake');
  await page.getByRole('button', { name: 'Review and resubmit' }).click();
  await page.getByRole('button', { name: 'Undo my changes' }).click();
  await page.getByRole('button', { name: 'Yes, undo' }).click();
  await expect(heading(page, 'Your application')).toBeVisible();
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
    ['coffeeChat', 'We would like to meet you'],
    ['waitlisted', 'You are on the waitlist'],
    ['rejected', 'We are not able to offer you a place'],
    ['accepted', 'Welcome to the club'],
  ] as const) {
    await releaseStage(admin, { applicationId, name }, stage);
    await page.goto('/');
    await page.getByRole('link', { name: 'Read it' }).click();
    await expect(heading(page, message)).toBeVisible();
    // A decision has no path and doesn't ask for edits.
    const undecided = stage === 'coffeeChat' ? 1 : 0;
    await expect(here).toHaveCount(undecided);
    await expect(
      page.getByRole('link', { name: 'Edit your application' }),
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
  await expect(heading(page, 'You haven’t started yet')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible();
});

test('explains a failed sign-in in plain words', async ({ page }) => {
  // Next adds an alert of its own, which is empty.
  const alert = page.getByRole('alert').filter({ hasText: /./ });
  await page.goto('/?signin=failed&error=server_error');
  await expect(alert).toHaveText('Sign-in didn’t work. Try again.');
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
  await expect(page.getByText('Applications are not open yet.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Continue with Google' }),
  ).toHaveCount(0);
  await expectAccessible(page);

  await page.goto(PORTAL.closed);
  await expect(page.getByText('Winter 2027 applications closed')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Sign in to see your status' }),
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
  await expect(
    heading(page, 'We don’t have an application from you'),
  ).toBeVisible();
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

  await page.getByRole('link', { name: 'What we do with your information' }).click();
  await expect(heading(page, 'What we do with your information')).toBeVisible();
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
