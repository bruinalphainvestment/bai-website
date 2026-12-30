import { defineConfig } from 'drizzle-kit';

/** `bunx drizzle-kit generate` writes a migration; lib/portal/db/migrate.ts applies them. */
export default defineConfig({
  dialect: 'postgresql',
  schema: './lib/portal/db/schema.ts',
  out: './drizzle',
});
