/**
 * Seeds the applicant portal: one application cycle and the portal page.
 *
 *   bun run sanity/seed/seed-application.ts --dry-run   # print, write nothing
 *   bun run sanity/seed/seed-application.ts             # create what is missing
 *   SEED_MODE=replace bun run sanity/seed/seed-application.ts   # overwrite both
 *
 * The default never touches a document that exists, so officers' edits are safe.
 *
 * Required env (`bun run` reads `.env.local`; a dry run needs none):
 *   - NEXT_PUBLIC_SANITY_PROJECT_ID
 *   - NEXT_PUBLIC_SANITY_DATASET (defaults to "production")
 *   - SANITY_API_WRITE_TOKEN (Editor or higher)
 */
import { createClient } from 'next-sanity';

import { applicationCycleDoc, applicationPortalDoc } from './application-content';

const PLACEHOLDER_PROJECT_ID = 'pPLACEHOLDR';

// The portal page refers to the cycle, so the cycle goes first.
const docs: { _id: string; _type: string }[] = [applicationCycleDoc, applicationPortalDoc];

function exitWithError(message: string): never {
  console.error(`\n  ${message}\n`);
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  const unknownArg = args.find((arg) => arg !== '--dry-run');
  if (unknownArg) exitWithError(`Unknown option: ${unknownArg}`);

  const mode = (process.env.SEED_MODE ?? 'preserve').trim();
  if (mode !== 'preserve' && mode !== 'replace') {
    exitWithError(`SEED_MODE must be 'preserve' or 'replace' (got '${mode}').`);
  }

  if (args.includes('--dry-run')) {
    console.log(JSON.stringify(docs, null, 2));
    console.log(`\n  Dry run (${mode} mode). Nothing was written.\n`);
    return;
  }

  const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID?.trim();
  const dataset =
    process.env.NEXT_PUBLIC_SANITY_DATASET?.trim() || 'production';
  const token = process.env.SANITY_API_WRITE_TOKEN?.trim();
  if (!projectId || projectId === PLACEHOLDER_PROJECT_ID) {
    exitWithError('Set NEXT_PUBLIC_SANITY_PROJECT_ID in .env.local first.');
  }
  if (!token) exitWithError('Set SANITY_API_WRITE_TOKEN in .env.local first.');

  const client = createClient({
    projectId,
    dataset,
    apiVersion:
      process.env.NEXT_PUBLIC_SANITY_API_VERSION?.trim() || '2025-01-01',
    token,
    useCdn: false,
    perspective: 'published',
  });

  console.log(`\n  Seeding ${projectId}/${dataset} (${mode} mode)`);
  for (const doc of docs) {
    if (mode === 'replace') {
      await client.createOrReplace(doc);
      console.log(`    ${doc._id}: written`);
      continue;
    }
    const existed = Boolean(await client.getDocument(doc._id));
    await client.createIfNotExists(doc);
    console.log(`    ${doc._id}: ${existed ? 'already there, kept' : 'created'}`);
  }
  console.log('  Done. Set the opening and closing times in the Studio.\n');
}

main().catch((err: unknown) => {
  console.error('\n  Seed failed:\n', err);
  process.exit(1);
});
