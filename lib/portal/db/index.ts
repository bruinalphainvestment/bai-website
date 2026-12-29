import 'server-only';

import path from 'node:path';

import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

import { databaseUrl, usesPglite } from '../env';
import * as schema from './schema';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const MIGRATIONS_FOLDER = path.join(process.cwd(), 'drizzle');

/**
 * PGlite is a dev dependency, so nothing here may load it at import time.
 * `dataDir` is a folder, or `memory://` in tests. Migrates itself.
 */
export async function openPglite(dataDir: string): Promise<Db> {
  const [{ PGlite }, pglite, { migrate }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
    import('drizzle-orm/pglite/migrator'),
  ]);
  const db = pglite.drizzle(await PGlite.create(dataDir), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}

function openNeon(): Db {
  // A pool over a websocket, because the HTTP driver has no real transactions.
  const pool = new Pool({
    connectionString: databaseUrl(),
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    query_timeout: 15_000,
  });
  // An idle connection that drops emits this; unhandled, it ends the process.
  pool.on('error', () => console.error('[portal] database connection dropped'));
  return drizzle(pool, { schema });
}

// On globalThis because Next can load this module more than once per process,
// and two PGlite instances would fight over one data folder.
const holder = globalThis as typeof globalThis & {
  __portalDb?: Promise<Db>;
};

export function getDb(): Promise<Db> {
  holder.__portalDb ??= open().catch((error: unknown) => {
    holder.__portalDb = undefined;
    throw error;
  });
  return holder.__portalDb;
}

async function open(): Promise<Db> {
  if (!usesPglite()) return openNeon();
  const { mkdir } = await import('node:fs/promises');
  const dataDir = path.join(process.cwd(), '.portal-dev', 'db');
  await mkdir(dataDir, { recursive: true });
  return openPglite(dataDir);
}

/** Tests only: use this database until the next call. */
export function setDbForTests(db: Db | undefined): void {
  holder.__portalDb = db && Promise.resolve(db);
}
