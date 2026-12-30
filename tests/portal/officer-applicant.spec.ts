/** What an applicant's page shows of the application, and how the pages look. */
import { applicationCycleDoc } from '../../sanity/seed/application-content';
import { expectAccessible, PORTAL, remoteApplication } from './helpers';
import {
  expect,
  heading,
  inPage,
  moveOnPage,
  showActivity,
  showReview,
  test,
  unique,
  type Applicant,
} from './officers';

/** The parts of a .docx that are checked: the zip header and its entry names. */
const DOCX = Buffer.from(
  'PK\x03\x04....[Content_Types].xml....word/document.xml....',
  'latin1',
);

async function submitWord(applicant: Applicant): Promise<void> {
  const upload = await applicant.context.request.post('/api/portal/files', {
    headers: { origin: PORTAL.open },
    multipart: {
      account: applicant.id,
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
  await inPage(applicant, async (page) => {
    const application = await remoteApplication(page, applicant);
    await application.save({ resume: file.id });
    await application.submit();
  });
}

test('shows every kind of answer, safely', async ({ dana, apply, open }) => {
  const applicant = await apply(unique('Bea '), {
    linkedin: 'linkedin.com/in/bea',
  });
  const page = await open(dana, `/review/${applicant.applicationId}`);
  await expect(heading(page)).toHaveText(applicant.name);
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

  const word = await apply(unique('Cal '));
  await submitWord(word);
  await page.goto(`/review/${word.applicationId}`);
  await expect(
    page.getByRole('link', { name: 'My resume.docx (downloads)' }),
  ).toHaveAttribute('download', 'My resume.docx');
  await expect(page.getByText(/^Word, \d+ KB$/)).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('cuts off neither a long name nor the facts beside it', async ({
  dana,
  apply,
  open,
}) => {
  const majors = 'Mathematics / Economics and Statistics';
  const long = await apply(
    `${unique('Maximiliana ')} de la Konstantinopoulou`,
    { majors },
  );
  const short = await apply(unique('Mia '), { majors });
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
});

test('has no accessibility errors and fits a small phone', async ({
  admin,
  apply,
  openReview,
}) => {
  const applicant = await apply(
    `${unique('Maximiliana ')} Konstantinopoulou-Featherstonehaugh de la Cruz`,
  );
  const page = await openReview(admin, applicant);
  await moveOnPage(page, 'accepted');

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
    await showActivity(page);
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
});
