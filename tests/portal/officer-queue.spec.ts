/** Going from one applicant to the next, and what the keys do. */
import { expectAccessible } from './helpers';
import {
  anyScore,
  controlSaving,
  countSaves,
  expect,
  expectLeft,
  gate,
  giveScore,
  heading,
  inPage,
  isSent,
  listed,
  moveOnPage,
  notes,
  notSaved,
  saved,
  score,
  searchFor,
  sentOf,
  showReview,
  stage,
  test,
  unique,
} from './officers';

test('moves through the filtered list with the keyboard, but not while typing', async ({
  dana,
  applyEach,
  open,
}) => {
  const name = unique('Ivy ');
  const [alpha, beta, gamma] = await applyEach(name, 'Alpha', 'Beta', 'Gamma');
  const page = await open(
    dana,
    `/review?sort=name&todo=application${searchFor(name)}`,
  );
  await page.getByRole('link', { name: alpha.name }).click();
  await expect(heading(page)).toHaveText(alpha.name);
  await expect(page.getByText('1 of 3')).toBeAttached();

  // Scoring takes Alpha out of "left to score", and next still leads to Beta.
  await page.keyboard.press('4');
  await showReview(page);
  await expect(score(page, 4)).toBeChecked();
  await expect(saved(page)).toBeVisible();
  await page.keyboard.press('j');
  await expect(heading(page)).toHaveText(beta.name);
  await expect(heading(page)).toBeFocused();
  await showReview(page);
  await notes(page).focus();
  await page.keyboard.type('jk 3');
  await expect(notes(page)).toHaveValue('jk 3');
  await expect(heading(page)).toHaveText(beta.name);
  await expect(score(page, 3)).not.toBeChecked();
  await notes(page).blur();
  await page.keyboard.press('j');
  await expect(heading(page)).toHaveText(gamma.name);
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(beta.name);
});

test('starts with the first applicant left to score', async ({
  dana,
  applyEach,
  open,
}) => {
  const name = unique('Wes ');
  const [alpha, beta] = await applyEach(name, 'Alpha', 'Beta');
  const page = await open(dana, `/review?sort=name${searchFor(name)}`);
  await expect(page.getByText(/^\d+ of \d+ scored$/)).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: alpha.name });
  await expect(row).toContainText('Sophomore, Economics');
  const start = page.getByRole('link', {
    name: /^(Start|Continue) reviewing$/,
  });
  await start.click();
  await expect(heading(page)).toHaveText(alpha.name);
  await expect(page.getByText('1 of 2', { exact: true })).toBeAttached();
  await page.keyboard.press('4');
  await showReview(page);
  await expect(saved(page)).toBeVisible();

  await page.getByRole('link', { name: 'All applicants' }).click();
  await expect(row).toContainText('4.0');
  await page.getByLabel('Not scored by you').check();
  await expect(listed(page)).toHaveText([beta.name]);
  await expect(page).toHaveURL(/unscored=1/);
  await start.click();
  await expect(heading(page)).toHaveText(beta.name);
});

test('leads from one unscored applicant to the next, and back to the list', async ({
  dana,
  applyEach,
  moveTo,
  open,
}) => {
  const name = unique('Oak ');
  const [alpha, beta, gamma, delta] = await applyEach(
    name,
    'Alpha',
    'Beta',
    'Gamma',
    'Delta',
  );
  // Delta has a decision, so nobody scores it any more.
  await moveTo(dana, delta, 'rejected');
  const page = await open(dana, `/review?sort=name${searchFor(name)}`);
  await page.getByRole('link', { name: beta.name }).click();
  await expect(heading(page)).toHaveText(beta.name);
  const next = page.getByRole('link', { name: 'Next unscored' });
  await expectLeft(page, 3);

  // Notes and a score that are still on their way when the officer goes on.
  const network = gate();
  await page.route('**/my-review', async (route) => {
    await network.opened;
    await route.continue();
  });
  await notes(page).fill('Typed before going on');
  await notes(page).blur();
  await page.keyboard.press('4');
  await expectLeft(page, 2);
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await expect(heading(page)).toBeFocused();

  // Past the end of the list it starts over, without what was just scored.
  await next.click();
  await expect(heading(page)).toHaveText(alpha.name);
  await expectLeft(page, 2);
  network.open();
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
  await expectLeft(page, 1);
  await notes(page).fill('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await notes(page).blur();
  await page.keyboard.press('5');
  await expect(page.getByText('left to score')).toHaveCount(0);
  await expect(saved(page)).toBeVisible();
  await page.getByRole('link', { name: 'Back to applicants' }).click();
  await expect(page).toHaveURL(/\/review\?sort=name#q=Oak/);
  await expect(listed(page)).toHaveCount(4);
});

test('stays in the round of the filter when applicants are moved meanwhile', async ({
  dana,
  lee,
  applyEach,
  moveTo,
  open,
}) => {
  const name = unique('Pip ');
  const [alpha, beta, delta, gamma] = await applyEach(
    name,
    'Alpha',
    'Beta',
    'Delta',
    'Gamma',
  );
  const page = await open(
    lee,
    `/review?stage=applied&sort=name${searchFor(name)}`,
  );
  await page
    .getByRole('link', { name: /^(Start|Continue) reviewing$/ })
    .click();
  await expect(heading(page)).toHaveText(alpha.name);
  await expectLeft(page, 4);

  // Beta isn't in this round any more, so nobody is led there.
  await moveTo(dana, beta, 'coffeeChat');
  await page.keyboard.press('4');
  await expectLeft(page, 2);
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(delta.name);
  await expectLeft(page, 2);

  // Gamma is moved after this page was read, and still gets no other round's score.
  await moveTo(dana, gamma, 'coffeeChat');
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await expectLeft(page, 1);
  await expect(stage(page)).toHaveValue('coffeeChat');
  await expect(
    page.getByRole('group', { name: 'Application score' }),
  ).toBeVisible();
  await page.keyboard.press('3');
  await expect(saved(page)).toBeVisible();
  await page.getByRole('button', { name: 'Coffee chat' }).click();
  await expect(anyScore(page)).toHaveCount(0);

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
});

test('opens every applicant on the round being scored, whatever led there', async ({
  dana,
  lee,
  applyEach,
  moveTo,
  open,
}) => {
  const name = unique('Wim ');
  const [alpha, beta, gamma] = await applyEach(name, 'Alpha', 'Beta', 'Gamma');
  const filtered = `/review?stage=applied&sort=name${searchFor(name)}`;

  // By a row that still says Applied, and then to a neighbor who has moved on.
  let page = await open(lee, filtered);
  await moveTo(dana, alpha, 'coffeeChat');
  await page.getByRole('link', { name: alpha.name }).click();
  await expect(heading(page)).toHaveText(alpha.name);
  await showReview(page);
  await expect(stage(page)).toHaveValue('coffeeChat');
  await expect(
    page.getByRole('group', { name: 'Application score' }),
  ).toBeVisible();
  await moveTo(dana, beta, 'coffeeChat');
  await page.keyboard.press('j');
  await expect(heading(page)).toHaveText(beta.name);
  await showReview(page);
  await expect(stage(page)).toHaveValue('coffeeChat');
  await expect(
    page.getByRole('group', { name: 'Application score' }),
  ).toBeVisible();

  // The round from before doesn't outlive a way in that names none.
  page = await open(lee, `/review?sort=name${searchFor(name)}`);
  await page.getByRole('link', { name: beta.name }).click();
  await expect(heading(page)).toHaveText(beta.name);
  await expectLeft(page, 2);
  await page.goto(`/review/${gamma.applicationId}?sort=name${searchFor(name)}`);
  await expect(heading(page)).toHaveText(gamma.name);
  await showReview(page);
  await expect(
    page.getByRole('group', { name: 'Application score' }),
  ).toBeVisible();
  await expectLeft(page, 1);
});

test('does not queue an applicant again whom the officer scored and moved', async ({
  dana,
  lee,
  applyEach,
  moveTo,
  open,
}) => {
  const name = unique('Rue ');
  const [alpha, beta, gamma] = await applyEach(name, 'Alpha', 'Beta', 'Gamma');
  await moveTo(lee, gamma, 'coffeeChat');
  const page = await open(dana, `/review?sort=name${searchFor(name)}`);
  await page.getByRole('link', { name: alpha.name }).click();
  await expect(heading(page)).toHaveText(alpha.name);
  await expectLeft(page, 2);
  await page.keyboard.press('5');
  await expect(saved(page)).toBeVisible();
  await moveOnPage(page, 'coffeeChat');
  await expectLeft(page, 1);
  await page.reload();
  await expectLeft(page, 1);

  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(beta.name);
  await expectLeft(page, 1);
  await page.keyboard.press('4');
  await expect(saved(page)).toBeVisible();
  await expect(page.getByText('left to score')).toHaveCount(0);

  // That was the last application, so the coffee chats are next.
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(gamma.name);
  await expectLeft(page, 2);
  await expect(
    page.getByRole('group', { name: 'Coffee chat score' }),
  ).toBeVisible();
  await page.keyboard.press('n');
  await expect(heading(page)).toHaveText(alpha.name);
});

test('keeps the order of the list while its applicants are scored', async ({
  dana,
  applyEach,
  open,
}) => {
  const name = unique('Tao ');
  const [alpha, beta, gamma] = await applyEach(name, 'Alpha', 'Beta', 'Gamma');
  const page = await open(dana, `/review?sort=application${searchFor(name)}`);
  await page.getByRole('link', { name: beta.name }).click();
  await expect(heading(page)).toHaveText(beta.name);
  await page.keyboard.press('5');
  await showReview(page);
  await expect(saved(page)).toBeVisible();

  // Beta is now first in the list, which would make Alpha the next one.
  await page.reload();
  await expect(page.getByText('2 of 3', { exact: true })).toBeAttached();
  await page.keyboard.press('j');
  await expect(heading(page)).toHaveText(gamma.name);
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(beta.name);
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(alpha.name);

  // The list itself has the new order, and opening someone there starts anew.
  await page.getByRole('link', { name: 'All applicants' }).click();
  await page.getByRole('link', { name: beta.name }).click();
  await expect(page.getByText('1 of 3', { exact: true })).toBeAttached();
});

test('opens a decided applicant on the last scored round, where keys give no score', async ({
  dana,
  lee,
  apply,
  moveTo,
  openReview,
}) => {
  const applicant = await apply(unique('Una '));
  const path = `/review/${applicant.applicationId}`;
  await moveTo(lee, applicant, 'coffeeChat');
  await inPage(lee, async (page) => {
    await page.goto(path);
    await showReview(page);
    await giveScore(page, 2);
    await expect(saved(page)).toBeVisible();
  });
  await moveTo(lee, applicant, 'rejected');
  expect(await sentOf(dana, path, ['"average":', '"score":2'])).toEqual([]);

  const page = await openReview(dana, applicant);
  const saves = countSaves(page);
  const round = (name: string) => page.getByRole('button', { name });
  await expect(round('Coffee chat')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('4');
  await expect(anyScore(page)).toHaveCount(0);
  expect(saves.count).toBe(0);

  // A click counts, and so do the keys while the scores have the focus.
  await giveScore(page, 3);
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
});

test('lists the keys, which do nothing behind the list or while typing', async ({
  dana,
  applyEach,
  openReview,
}) => {
  const name = unique('Elm ');
  const [one, two] = await applyEach(name, 'One', 'Two');
  const page = await openReview(dana, one, `?sort=name${searchFor(name)}`);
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
  await expect(anyScore(page)).toHaveCount(0);

  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  }
  await page.keyboard.press('j');
  await expect(heading(page)).toHaveText(two.name);
});

test('ignores a score key while the next applicant is loading', async ({
  dana,
  applyEach,
  openReview,
}) => {
  const name = unique('Sky ');
  const [alpha, beta] = await applyEach(name, 'Alpha', 'Beta');
  const page = await openReview(dana, alpha, `?sort=name${searchFor(name)}`);
  const saves = countSaves(page);
  const network = gate();
  await page.route(
    ({ pathname }) => pathname === `/review/${beta.applicationId}`,
    async (route) => {
      await network.opened;
      await route.continue();
    },
  );

  await page.keyboard.press('j');
  await page.keyboard.press('3');
  await expect(heading(page)).toHaveText(alpha.name);
  await page.keyboard.press('4');
  network.open();
  await expect(heading(page)).toHaveText(beta.name);
  await showReview(page);
  await expect(anyScore(page)).toHaveCount(0);
  expect(saves.count).toBe(0);

  await page.keyboard.press('5');
  await expect(saved(page)).toBeVisible();
  await expect(score(page, 5)).toBeChecked();
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(alpha.name);
  await showReview(page);
  await expect(anyScore(page)).toHaveCount(0);
});

test('ignores a score key once any link on the page was followed', async ({
  dana,
  applyEach,
  openReview,
}) => {
  const [alpha, beta] = await applyEach(unique('Zoe '), 'Alpha', 'Beta');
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
  await expect(notSaved(page)).toBeVisible();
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
    await expect(anyScore(page)).toHaveCount(0);
  }
  saving.isDown = false;
  isOpen = true;
  await expect(heading(page)).toHaveText(alpha.name);
  await showReview(page);
  await expect(anyScore(page)).toHaveCount(0);
  // Here the keys work again.
  await page.keyboard.press('4');
  await expect(score(page, 4)).toBeChecked();
  await expect(saved(page)).toBeVisible();
});
