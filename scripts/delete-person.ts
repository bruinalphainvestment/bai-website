/**
 * Deletes everything the portal has about one person, when they ask for it.
 *
 *   bun run portal:delete-person -- --email <email>             only counts
 *   bun run portal:delete-person -- --email <email> --confirm   deletes
 *
 * docs/HANDOFF.md has the whole procedure.
 */
import { parseArgs } from 'node:util';

import {
  deletePerson,
  missingSettings,
  type PersonCounts,
} from '../lib/portal/data/person';
import { databaseHost } from '../lib/portal/env';

const LABELS: Record<keyof PersonCounts, string> = {
  applications: 'Applications',
  files: 'Uploaded files',
  reviews: 'Reviews about them',
  events: 'History entries',
  emails: 'Email records',
  sessions: 'Sessions',
  accounts: 'Sign-in accounts',
  reviewsOfOthers: 'Reviews they wrote about others (kept without their name)',
  officerEntries: 'Other officer records (kept without their name)',
};

const REFUSALS = {
  missing:
    'Nobody signs in with that address. Ask which Google account they applied with.',
  officer:
    'That is an officer. Remove them at Review > Officers first (or from PORTAL_ADMIN_EMAILS). The reviews they wrote are kept.',
};

async function main(): Promise<number> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    options: {
      email: { type: 'string' },
      confirm: { type: 'boolean', default: false },
    },
  });
  const { email, confirm } = values;
  if (!email) {
    console.error('Usage: bun run portal:delete-person -- --email <email>');
    return 1;
  }
  console.log(`Database: ${databaseHost()}`);
  const missing = missingSettings();
  if (missing.length > 0) {
    console.error(`Not set: ${missing.join(', ')}. Nothing was deleted.`);
    return 1;
  }

  const result = await deletePerson(email, {
    confirm,
    announce: (pathnames) => {
      if (pathnames.length === 0) return;
      console.log(
        'Keep this list until it says "Deleted." below. If it never does, delete these files by hand in Vercel > Storage > Blob:',
      );
      for (const pathname of pathnames) console.log(`  ${pathname}`);
    },
  });
  if (!result.ok) {
    console.error(`${REFUSALS[result.reason]} Nothing was deleted.`);
    return 1;
  }
  for (const [kind, label] of Object.entries(LABELS)) {
    console.log(`  ${label}: ${result.counts[kind as keyof PersonCounts]}`);
  }
  if (!confirm) {
    console.log('Nothing was deleted. Add --confirm to delete this for good.');
    return 0;
  }
  if (result.leftovers.length > 0) {
    console.error(
      'Deleted from the database, but these files could not be deleted. Delete them by hand in Vercel > Storage > Blob:',
    );
    for (const pathname of result.leftovers) console.error(`  ${pathname}`);
    return 1;
  }
  console.log('Deleted.');
  return 0;
}

main()
  .catch((error: unknown) => {
    console.error(
      'Failed:',
      error instanceof Error ? error.message : 'unknown error',
    );
    return 1;
  })
  // The database pool would keep the process alive.
  .then((code) => process.exit(code));
