/** The list with its filters, and moving applicants to another stage. */
import { expectAccessible } from './helpers';
import {
  expect,
  heading,
  isSent,
  listed,
  refresh,
  searchFor,
  showActivity,
  stage,
  test,
  unique,
  type Applicant,
} from './officers';

test('keeps the list’s filters in the address', async ({
  dana,
  applyEach,
  moveTo,
  open,
}) => {
  const name = unique('Kit ');
  const [alpha, beta] = await applyEach(name, 'Alpha', 'Beta');
  await moveTo(dana, beta, 'coffeeChat');

  const page = await open(dana, '/review');
  const search = page.getByLabel('Search by name or email');
  await search.fill(name);
  await expect(listed(page)).toHaveText([beta.name, alpha.name]);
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
  await expect(listed(page)).toHaveText([beta.name]);

  await page.reload();
  await expect(listed(page)).toHaveText([beta.name]);
  await listed(page).first().click();
  await expect(heading(page)).toHaveText(beta.name);
  await page.goBack();
  await expect(search).toHaveValue(name.trim());
  await expect(listed(page)).toHaveText([beta.name]);

  await search.fill('nobody at all');
  await expect(page.getByText('No applicants match.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all applicants' }).click();
  await expect(listed(page).first()).toBeVisible();

  const csv = await dana.context.request.get(
    (await page
      .getByRole('link', { name: 'Download CSV' })
      .getAttribute('href')) ?? '',
  );
  expect(await csv.text()).toContain(alpha.name);
});

test('changes no stage that another officer changed since', async ({
  dana,
  lee,
  apply,
  moveTo,
  openReview,
}) => {
  const applicant = await apply(unique('Vic '));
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
  await showActivity(page);
  await expect(
    page.getByText(
      `Stage changed from Interview to Not selected by ${dana.email}`,
    ),
  ).toBeVisible();
  await expect(stage(page)).toHaveValue('rejected');
});

test('moves several applicants at once, which no applicant can see', async ({
  dana,
  lee,
  applyEach,
  moveTo,
  open,
  openReview,
}) => {
  const name = unique('Xan ');
  const [alpha, beta, gamma] = await applyEach(name, 'Alpha', 'Beta', 'Gamma');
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
  await expect(listed(page)).toHaveCount(3);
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
  await expect(listed(page)).toHaveCount(3);
  // The box takes out only the applicants shown.
  await search.fill(alpha.name);
  await all.uncheck();
  await expect(bar.getByText('1 selected, 1 not shown')).toBeVisible();
  await bar.getByRole('button', { name: 'Clear selection' }).click();
  await expect(bar).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  await search.fill(name);
  await expect(listed(page)).toHaveCount(3);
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
  await expect(stage(await openReview(dana, alpha))).toHaveValue('coffeeChat');
});

test('never undoes what another officer did to a selected applicant', async ({
  dana,
  lee,
  applyEach,
  moveTo,
  open,
}) => {
  const name = unique('Yan ');
  const [alpha, beta, gamma] = await applyEach(name, 'Alpha', 'Beta', 'Gamma');
  const page = await open(dana, `/review?sort=name${searchFor(name)}`);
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
  await page.goto(`/review?stage=coffeeChat${searchFor(name)}`);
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
});
