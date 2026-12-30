/** An officer's score and notes save by themselves, and nothing typed is lost. */
import { expectAccessible, PORTAL } from './helpers';
import {
  controlSaving,
  expect,
  gate,
  giveScore,
  heading,
  isSent,
  notes,
  notSaved,
  saved,
  score,
  searchFor,
  showReview,
  switchAccount,
  test,
  unique,
} from './officers';

test('saves notes by itself and never loses them', async ({
  dana,
  applyEach,
  openReview,
}) => {
  const name = unique('Fay ');
  const [one, two] = await applyEach(name, 'One', 'Two');
  const page = await openReview(dana, one, `?sort=name${searchFor(name)}`);

  // A reload before the pause that saves.
  await notes(page).fill('Typed and reloaded');
  await page.reload();
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed and reloaded');
  await expect(saved(page)).toBeVisible();

  // Leaving right after typing, and coming back both ways.
  await notes(page).fill('Typed and left');
  await page.getByRole('link', { name: 'Next applicant' }).click();
  await expect(heading(page)).toHaveText(two.name);
  await page.goBack();
  await expect(heading(page)).toHaveText(one.name);
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed and left');
  await expect
    .poll(() => isSent(dana, `/review/${one.applicationId}`, 'Typed and left'))
    .toBe(true);

  // No connection: say so, keep the text, and save when it is back.
  const saving = await controlSaving(page);
  saving.isDown = true;
  await notes(page).fill('Typed offline');
  await expect(notSaved(page)).toBeVisible();
  await expect(page.getByText('Not saved. No connection.')).toBeVisible();
  await page.getByRole('link', { name: 'Next applicant' }).click();
  await expect(page.getByText('is not saved yet')).toBeVisible();
  await page.getByRole('link', { name: 'Open review' }).click();
  await expect(heading(page)).toHaveText(one.name);
  await showReview(page);
  await expect(notes(page)).toHaveValue('Typed offline');
  saving.isDown = false;
  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(saved(page)).toBeVisible();
  expect(
    await isSent(dana, `/review/${one.applicationId}`, 'Typed offline'),
  ).toBe(true);

  // Nothing an officer writes ends up in the address.
  expect(page.url()).not.toContain('Typed');
});

test('keeps what two pages write in the same review', async ({
  dana,
  apply,
  openReview,
}) => {
  const applicant = await apply(unique('Nia '));
  const laptop = await openReview(dana, applicant);
  const phone = await openReview(dana, applicant);

  // The phone hasn't seen these notes. Its score must not erase them.
  await notes(laptop).fill('From the laptop');
  await expect(saved(laptop)).toBeVisible();
  await giveScore(phone, 3);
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
  await giveScore(phone, 2);
  await expect(saved(phone)).toBeVisible();
  await giveScore(laptop, 5);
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
});

test('saves notes that were left behind when the session ended', async ({
  dana,
  lee,
  apply,
  openReview,
  signIn,
}) => {
  const applicant = await apply(unique('Ola '));
  const again = await signIn(dana.name, dana.email);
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
  await switchAccount(again, lee);
  await page.getByRole('link', { name: 'All applicants' }).click();
  await expect(heading(page)).toContainText('applicants');
  await expect(page.getByText('not saved yet')).toHaveCount(0);

  // Any officers' page picks it up once the right one is back.
  const saving = await controlSaving(page);
  saving.isDown = true;
  await switchAccount(again, dana);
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
});

test('shows what was typed when a reload overtakes the save', async ({
  browserName,
  dana,
  apply,
  openReview,
}) => {
  test.skip(
    browserName === 'webkit',
    'Playwright can’t hold back an old page’s requests in Safari’s engine.',
  );
  const applicant = await apply(unique('Quin '));
  const path = `/review/${applicant.applicationId}`;
  const page = await openReview(dana, applicant);

  // The server makes the new page, then stores the notes, then both arrive.
  const rendered = gate();
  await page.route('**/my-review', async (route) => {
    await rendered.opened;
    await route.continue();
  });
  await page.route(
    ({ pathname }) => pathname === path,
    async (route) => {
      if (!route.request().isNavigationRequest()) return route.continue();
      const stored = page.waitForResponse('**/my-review');
      const response = await route.fetch();
      rendered.open();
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
});

test('does not bring back text or a score that was removed', async ({
  dana,
  apply,
  openReview,
}) => {
  const applicant = await apply(unique('Pam '));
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

  await giveScore(page, 4);
  await expect(saved(page)).toBeVisible();
  const saving = await controlSaving(page);
  saving.isDown = true;
  await page.getByRole('button', { name: 'Clear score' }).click();
  await expect(notSaved(page)).toBeVisible();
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
});

test('warns before closing a page with something unsaved, and forgets old drafts', async ({
  dana,
  apply,
  openReview,
}) => {
  const applicant = await apply(unique('Rae '));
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
});

test('saves what was just typed when the officer signs out', async ({
  dana,
  apply,
  openReview,
  signIn,
}) => {
  const applicant = await apply(unique('Val '));
  const leaving = await signIn(dana.name, dana.email);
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
});

test('leads back to another round that did not save', async ({
  dana,
  applyEach,
  openReview,
}) => {
  const [applicant, other] = await applyEach(unique('Uma '), 'One', 'Two');
  const page = await openReview(dana, applicant, '?round=application');
  const round = (label: RegExp) => page.getByRole('button', { name: label });
  const saving = await controlSaving(page);
  saving.isDown = true;
  await notes(page).fill('About the application');
  await expect(notSaved(page)).toBeVisible();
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
});
