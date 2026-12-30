/** Who gets in, what each officer is sent, and in whose name something is done. */
import { ADMIN_EMAIL, PORTAL } from './helpers';
import {
  addOfficer,
  expect,
  giveScore,
  heading,
  inPage,
  isSent,
  listed,
  moveOnPage,
  notes,
  putScore,
  saved,
  sentOf,
  showActivity,
  showReview,
  stage,
  switchAccount,
  test,
  unique,
} from './officers';

test('only officers get in, and only admins release or manage officers', async ({
  admin,
  dana,
  request: visitor,
  apply,
  open,
}) => {
  const applicant = await apply(unique('Ann '));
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
  expect(await putScore(applicant, applicant)).toBe(404);

  const signedOut = await visitor.get('/review', { maxRedirects: 0 });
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
});

test('never shows officers their own application', async ({
  admin,
  dana,
  apply,
  open,
}) => {
  const both = await apply(unique('Hal '));
  await inPage(admin, async (page) => {
    await page.goto('/review/officers');
    await addOfficer(page, both);
  });
  const own = `/review/${both.applicationId}`;
  expect((await dana.context.request.get(own)).status()).toBe(200);
  expect((await both.context.request.get(own)).status()).toBe(404);
  const other = await apply(unique('Jo '));
  expect(await putScore(both, other)).toBe(200);
  expect(await putScore(both, both)).toBe(404);

  const page = await open(both, '/review');
  await expect(page.getByText('Your own application is hidden.')).toBeVisible();
  expect(await isSent(both, '/review', other.applicationId)).toBe(true);
  expect(await isSent(both, '/review', both.applicationId)).toBe(false);
  const link = page.getByRole('link', { name: 'Download CSV' });
  const csv = (await link.getAttribute('href')) ?? '';
  expect(await isSent(both, csv, other.name)).toBe(true);
  expect(await isSent(both, csv, both.name)).toBe(false);
});

test('hides other reviews until I score, in the page and in what is sent', async ({
  admin,
  dana,
  lee,
  apply,
  open,
  openReview,
}) => {
  const applicant = await apply(unique('Eve '));
  const path = `/review/${applicant.applicationId}`;
  const secret = unique('secretnote');

  const first = await openReview(dana, applicant);
  await expect(
    first.getByRole('group', { name: 'Application score 1 low, 5 high' }),
  ).toBeVisible();
  await notes(first).fill(`${secret} from Dana`);
  await giveScore(first, 2);
  await expect(saved(first)).toBeVisible();

  for (const url of [path, `${path}?reveal=application&averages=shown`]) {
    expect(
      await sentOf(lee, url, ['1 other review', secret, '2 of 5', '"score":2']),
    ).toEqual(['1 other review']);
  }
  const list = await open(lee, `/review?averages=shown#q=${applicant.email}`);
  const row = list.getByRole('row').filter({ hasText: applicant.name });
  await expect(row).toContainText('1 score');
  await expect(row).not.toContainText('2.0');

  const second = await openReview(lee, applicant);
  await notes(second).fill('Mine first');
  await expect(saved(second)).toBeVisible();
  await expect(second.getByText(secret)).toHaveCount(0);
  await giveScore(second, 5);
  await expect(second.getByText(`${secret} from Dana`)).toBeVisible();
  await expect(second.getByText('Average 3.5 from 2 scores')).toBeVisible();
  await showActivity(second);
  await expect(
    second.getByText(`Application review saved by ${lee.name}`),
  ).toBeVisible();

  // An admin can look first, on purpose.
  expect(await isSent(admin, path, secret)).toBe(false);
  const third = await openReview(admin, applicant);
  await third.getByRole('link', { name: 'Show other reviews' }).click();
  await expect(third.getByText(`${secret} from Dana`)).toBeVisible();
});

test('tells the browser who is left to score, and nothing about other scores', async ({
  dana,
  lee,
  applyEach,
  openReview,
}) => {
  const [one, two] = await applyEach(unique('Fir '), 'One', 'Two');
  const secret = unique('secretnote');
  const first = await openReview(dana, two);
  await notes(first).fill(secret);
  await giveScore(first, 2);
  await expect(saved(first)).toBeVisible();

  expect(
    await sentOf(lee, `/review/${one.applicationId}?averages=shown`, [
      two.applicationId,
      secret,
      two.name,
      '"average":',
      '"score":2',
    ]),
  ).toEqual([two.applicationId]);
});

test('never sends the server a name that was searched for', async ({
  admin,
  dana,
  applyEach,
  open,
}) => {
  const name = unique('Quill');
  const [alpha, beta] = await applyEach(name, 'Alpha', 'Beta');
  await inPage(dana, async (page) => {
    await page.goto(`/review/${alpha.applicationId}`);
    await showReview(page);
    await giveScore(page, 2);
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
  const both = [beta.name, alpha.name];
  await box.fill(name);
  await expect(listed(page)).toHaveText(both);
  await expect(page).toHaveURL(`${PORTAL.open}/review#q=${name}`);
  await page.getByRole('link', { name: 'Show all averages' }).click();
  await expect(page).toHaveURL(/averages=shown#q=/);
  await expect(listed(page)).toHaveText(both);

  // Through an applicant's page, with everything there that asks the server.
  await listed(page).last().click();
  await expect(heading(page)).toHaveText(alpha.name);
  await expect(page.getByText('2 of 2')).toBeAttached();
  await showReview(page);
  await page.getByRole('link', { name: 'Show other reviews' }).click();
  await expect(page.getByText('Average 2.0 from 1 score')).toBeVisible();
  await giveScore(page, 4);
  await expect(page.getByText('Average 3.0 from 2 scores')).toBeVisible();
  await moveOnPage(page, 'coffeeChat');
  await page.getByRole('button', { name: 'Coffee chat' }).click();
  await page.reload();
  await expect(page.getByText('2 of 2')).toBeAttached();
  await page.keyboard.press('k');
  await expect(heading(page)).toHaveText(beta.name);
  await expect(page.getByText('1 of 2')).toBeAttached();

  // Back, a reload and the arrow all lead to the same search.
  await page.goBack();
  await expect(heading(page)).toHaveText(alpha.name);
  await page.getByRole('link', { name: 'All applicants' }).click();
  await expect(box).toHaveValue(name);
  await expect(listed(page)).toHaveText(both);
  await page.reload();
  await expect(box).toHaveValue(name);
  await expect(listed(page)).toHaveText(both);
  // A link to the list by itself starts anew.
  await page.getByRole('link', { name: 'Applicants', exact: true }).click();
  await expect(box).toHaveValue('');
  await page.goBack();
  await expect(box).toHaveValue(name);

  expect(sent.length).toBeGreaterThan(10);
  expect(sent.filter((text) => text.includes(name))).toEqual([]);
});

test('refuses to save one officer’s notes as another’s', async ({
  dana,
  lee,
  apply,
  openReview,
  signIn,
}) => {
  const applicant = await apply(unique('Gus '));
  const other = await signIn(lee.name, lee.email);
  const page = await openReview(other, applicant);
  await switchAccount(other, dana);
  await notes(page).fill('Lee wrote this');
  await expect(
    page.getByText('This browser is signed in to a different account.'),
  ).toBeVisible();
  expect(
    await isSent(dana, `/review/${applicant.applicationId}`, 'Lee wrote this'),
  ).toBe(false);
});

test('changes no stage in the name of someone who signed in since', async ({
  dana,
  lee,
  apply,
  openReview,
  signIn,
}) => {
  const applicant = await apply(unique('Gil '));
  const other = await signIn(lee.name, lee.email);
  const page = await openReview(other, applicant);
  await switchAccount(other, dana);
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
  await moveOnPage(page, 'accepted');
  await showActivity(page);
  await expect(
    page.getByText(`Stage changed from Applied to Accepted by ${dana.email}`),
  ).toBeVisible();
  await expect(page.getByText(`by ${lee.email}`)).toHaveCount(0);
});

test('releases, sends and adds nothing in the name of another admin', async ({
  admin,
  dana,
  apply,
  moveTo,
  open,
  openReview,
  signIn,
}) => {
  const applicant = await apply(unique('Gwen '));
  await moveTo(dana, applicant, 'finalRound');
  const second = await signIn(unique('Ada '));
  await inPage(admin, async (page) => {
    await page.goto('/review/officers');
    await page.getByLabel('Role').selectOption('admin');
    await addOfficer(page, second);
  });

  const shared = await signIn(admin.name, ADMIN_EMAIL);
  const release = await open(shared, '/review/release');
  const officers = await open(shared, '/review/officers');
  const detail = await openReview(shared, applicant);
  await switchAccount(shared, second);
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

  await showActivity(detail);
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
  await showActivity(detail);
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
});
