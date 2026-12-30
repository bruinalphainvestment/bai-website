/** What only admins do: releasing decisions, and choosing who may review. */
import type { Page } from '@playwright/test';

import { ADMIN_EMAIL, PORTAL } from './helpers';
import {
  expect,
  htmlOf,
  isSent,
  moveOnPage,
  refresh,
  test,
  unique,
  type Applicant,
  type Person,
} from './officers';

test('tells applicants nothing until an admin releases it', async ({
  admin,
  dana,
  applyEach,
  open,
  openReview,
}) => {
  const people = await applyEach(unique('Max '), 'One', 'Two', 'Three');
  const [one, two, three] = people;
  const move = async (person: Person, whom: Applicant, to: string) => {
    const page = await openReview(person, whom);
    await moveOnPage(page, to);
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
});

test('releases only the decisions that were selected and shown', async ({
  admin,
  dana,
  applyEach,
  moveTo,
  open,
}) => {
  const [one, two] = await applyEach(unique('Uma '), 'One', 'Two');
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
});

test('manages officers and explains every refusal', async ({
  admin,
  dana,
  open,
  signIn,
}) => {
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

  const temp = await signIn(unique('Temp '));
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
});
