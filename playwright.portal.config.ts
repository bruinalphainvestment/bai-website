import { tmpdir } from 'node:os';
import path from 'node:path';

import { defineConfig, devices } from '@playwright/test';

import { ADMIN_EMAIL, PORTAL } from './tests/portal/helpers';

/**
 * The applicant portal, against a production build and a new local database.
 *
 *   bunx playwright test -c playwright.portal.config.ts
 *
 * Set PORTAL_E2E_BROWSER=webkit to run them in Safari's engine instead of Chrome's.
 *
 * It builds the app once and starts it three times, because whether applications
 * are upcoming, open or closed is fixed for a server. Set PORTAL_E2E_BUILD=skip
 * to use the build that is already in .next, and PORTAL_E2E_PORT to another port
 * to run beside someone else's tests.
 */
const [DESKTOP, PHONE] =
  process.env.PORTAL_E2E_BROWSER === 'webkit'
    ? [devices['Desktop Safari'], devices['iPhone 13']]
    : [devices['Desktop Chrome'], devices['Pixel 5']];

const ROOT = __dirname;
const RUN_DIR = path.join(
  tmpdir(),
  `bai-portal-e2e-${new URL(PORTAL.open).port}`,
);
/** What `next start` and the database need from the working directory. */
const LINKS = [
  '.next',
  'drizzle',
  'next.config.ts',
  'node_modules',
  'package.json',
  'public',
];

type State = keyof typeof PORTAL;

/**
 * The database and uploads live in the working directory, so each server gets
 * its own empty one with links to the app. Your own .portal-dev is not touched.
 */
function server(state: State) {
  const directory = path.join(RUN_DIR, state);
  const isFirst = state === 'open';
  const build =
    process.env.PORTAL_E2E_BUILD === 'skip' ? 'true' : 'bunx next build';
  const { port } = new URL(PORTAL[state]);
  return {
    name: state,
    command: [
      // One at a time, in the order below, so the first one builds for all.
      ...(isFirst ? [build] : []),
      `rm -rf '${directory}'`,
      `mkdir -p '${directory}'`,
      `ln -s ${LINKS.map((link) => `'${path.join(ROOT, link)}'`).join(' ')} '${directory}'`,
      `cd '${directory}'`,
      `exec node node_modules/next/dist/bin/next start --port ${port}`,
    ].join(' && '),
    cwd: ROOT,
    url: PORTAL[state],
    timeout: 300_000,
    reuseExistingServer: false,
    env: {
      PORTAL_FIXTURE: state,
      PORTAL_DB: 'pglite',
      PORTAL_TEST_AUTH: '1',
      PORTAL_URL: PORTAL[state],
      PORTAL_ADMIN_EMAILS: ADMIN_EMAIL,
      BETTER_AUTH_SECRET: 'only-for-playwright-on-this-machine',
      // Never a real service, whatever this shell has set.
      VERCEL: '',
      DATABASE_URL: '',
      BLOB_READ_WRITE_TOKEN: '',
      CLOUDFLARE_EMAIL_TOKEN: '',
      GOOGLE_CLIENT_ID: '',
    },
  };
}

export default defineConfig({
  testDir: 'tests/portal',
  outputDir: 'test-results/portal',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // After dozens of windows, Playwright's WebKit can stall while it opens or closes
  // one. A retry gets a new browser, and is reported as flaky.
  retries:
    process.env.CI || process.env.PORTAL_E2E_BROWSER === 'webkit' ? 1 : 0,
  workers: 4,
  // The longest ones come close to the usual 30 seconds.
  timeout: 60_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: PORTAL.open,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...DESKTOP,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'phone',
      use: { ...PHONE, viewport: { width: 375, height: 812 } },
    },
  ],
  webServer: [server('open'), server('upcoming'), server('closed')],
});
