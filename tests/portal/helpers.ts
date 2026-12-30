import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import { expect, type APIResponse, type Page } from '@playwright/test';

import type { Answers, Stage } from '../../lib/portal/types';
import { applicationCycleDoc } from '../../sanity/seed/application-content';

/** Set it to run beside someone else's tests: this port and the next two are used. */
const FIRST_PORT = Number(process.env.PORTAL_E2E_PORT || 3100);

/** One server per state of the sample cycle. See playwright.portal.config.ts. */
export const PORTAL = {
  open: `http://apply.localhost:${FIRST_PORT}`,
  upcoming: `http://apply.localhost:${FIRST_PORT + 1}`,
  closed: `http://apply.localhost:${FIRST_PORT + 2}`,
} as const;

/** An admin from the start on every test server. */
export const ADMIN_EMAIL = 'admin@example.com';
const PASSWORD = 'only-for-tests';

export type Person = { id: string; name: string; email: string };

/** Playwright's own requests carry no Origin, and the portal refuses those. */
function post(
  page: Page,
  path: string,
  options: Parameters<Page['request']['post']>[1],
  origin: string,
): Promise<APIResponse> {
  return page.request.post(`${origin}${path}`, {
    ...options,
    headers: { ...options?.headers, origin },
  });
}

/**
 * Signs this page's browser in as a new person, or as the person who already
 * has `email`. Every call without one makes someone nobody else is using.
 */
export async function signIn(
  page: Page,
  name: string,
  {
    email = `${randomUUID()}@example.com`,
    origin = PORTAL.open,
  }: { email?: string; origin?: string } = {},
): Promise<Person> {
  let response = await post(
    page,
    '/api/auth/sign-up/email',
    { data: { name, email, password: PASSWORD } },
    origin,
  );
  if (!response.ok()) {
    response = await post(
      page,
      '/api/auth/sign-in/email',
      { data: { email, password: PASSWORD } },
      origin,
    );
  }
  expect(response.ok(), 'signed in').toBe(true);
  const { user } = (await response.json()) as { user: { id: string } };
  return { id: user.id, name, email };
}

/** Signed in as an officer who can do everything. */
export function signInAsAdmin(page: Page, origin?: string): Promise<Person> {
  return signIn(page, 'Avery Admin', { email: ADMIN_EMAIL, origin });
}

/** The smallest file that is really a PDF. */
export function samplePdf(name = 'resume.pdf') {
  const body = [
    '%PDF-1.4',
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj',
    'trailer<</Root 1 0 R>>',
    '%%EOF',
  ].join('\n');
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(body) };
}

/** So many different words. */
export function words(amount: number): string {
  return Array.from({ length: amount }, (_, i) => `word${i + 1}`).join(' ');
}

/** A complete application, except for the resume, which needs an upload. */
export const SAMPLE_ANSWERS: Answers = {
  name: 'Sample Applicant',
  email: 'sample@g.ucla.edu',
  grade: 'Sophomore',
  majors: 'Economics',
  linkedin: 'https://linkedin.com/in/sample',
  'weekly-meetings': 'Yes',
  committees: [
    'Trading',
    'Consulting',
    'Investment Banking',
    'Wealth Management',
  ],
  'one-food': 'Dumplings',
  ambition: '8',
  'problem-solved': words(120),
  'most-creative': words(60),
};

/** A person's application, the way their browser would write to it. */
export type RemoteApplication = {
  id: string;
  /** Changes these answers in the draft and leaves the others alone. */
  save: (answers: Answers) => Promise<void>;
  submit: () => Promise<void>;
};

/**
 * The person's application from outside the page under test, like another tab
 * or device. They must have opened the form, or uploaded a file, before.
 */
export async function remoteApplication(
  page: Page,
  person: Person,
  origin: string = PORTAL.open,
): Promise<RemoteApplication> {
  const send = async (path: string, data: object) => {
    const response = await post(
      page,
      `/form/${path}`,
      { data: { account: person.id, ...data } },
      origin,
    );
    const reply = (await response.json()) as {
      ok: boolean;
      formId: string;
      application: { id: string; version: number; answers: Answers };
    };
    expect(reply.ok, `${path} worked`).toBe(true);
    return reply;
  };
  const write = async (path: string, changes: Answers) => {
    const { formId, application } = await send('latest', {});
    await send(path, {
      application: application.id,
      formId,
      version: application.version,
      answers: { ...application.answers, ...changes },
    });
  };

  return {
    id: (await send('latest', {})).application.id,
    save: (answers) => write('save', answers),
    submit: () => write('submit', {}),
  };
}

/**
 * Fills in a whole application without clicking through the form or submitting
 * it. The page must be signed in as `person`.
 */
export async function fillApplication(
  page: Page,
  person: Person,
  answers: Answers = {},
  origin: string = PORTAL.open,
): Promise<RemoteApplication> {
  const upload = await post(
    page,
    '/api/portal/files',
    {
      multipart: {
        account: person.id,
        cycleId: applicationCycleDoc._id,
        questionKey: 'resume',
        file: samplePdf(),
      },
    },
    origin,
  );
  expect(upload.status(), 'resume uploaded').toBe(201);
  const { file } = (await upload.json()) as { file: { id: string } };

  const application = await remoteApplication(page, person, origin);
  await application.save({
    ...SAMPLE_ANSWERS,
    name: person.name,
    resume: file.id,
    ...answers,
  });
  return application;
}

/**
 * Submits a whole application without clicking through the form, for tests about
 * what happens next. The page must be signed in as `person`.
 */
export async function submitApplication(
  page: Page,
  person: Person,
  answers: Answers = {},
  origin: string = PORTAL.open,
): Promise<{ applicationId: string }> {
  const application = await fillApplication(page, person, answers, origin);
  await application.submit();
  return { applicationId: application.id };
}

/** Moves an application, which the applicant can't see until it is released. */
export async function moveStage(
  admin: Page,
  applicationId: string,
  stage: Stage,
): Promise<void> {
  await admin.goto(`/review/${applicationId}`);
  const moved = admin.waitForResponse(
    (response) => response.request().method() === 'POST',
  );
  await admin.getByRole('combobox', { name: 'Stage' }).selectOption(stage);
  await moved;
}

/** Moves an application and lets the applicant see it, as an admin would. */
export async function releaseStage(
  admin: Page,
  applicant: { applicationId: string; name: string },
  stage: Stage,
): Promise<void> {
  await moveStage(admin, applicant.applicationId, stage);
  await admin.goto('/review/release');
  await admin.getByRole('checkbox', { name: applicant.name }).check();
  await admin.getByRole('button', { name: 'Review and release' }).click();
  await admin.getByRole('button', { name: 'Release 1 decision' }).click();
  await expect(admin.getByText('Released to 1 applicant.')).toBeVisible();
}

/** No accessibility problems that a machine can find, at the level we hold to. */
export async function expectAccessible(page: Page): Promise<void> {
  // After following a link, the title arrives a moment after the page does.
  await expect(page).toHaveTitle(/\S/);
  // Text that is fading in has less contrast than it will have.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(({ playState }) => playState !== 'running'),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target, failureSummary }) => [
        target.join(' '),
        failureSummary,
      ]),
    })),
  ).toEqual([]);
}
