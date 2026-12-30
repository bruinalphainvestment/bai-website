import 'server-only';

import type { Pool, PoolClient } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';

import type { Db } from '.';
import * as schema from './schema';

/**
 * Drizzle puts every parameter of a failed query (answers, notes, emails) in
 * the error message, and Next and better-auth print errors they don't catch.
 * This is what the portal throws instead. The original is not kept as `cause`,
 * because that gets printed too.
 */
export class DatabaseError extends Error {
  /** From Postgres, such as `23505`, or from the connection, such as `ECONNRESET`. */
  readonly code: string | null;

  constructor(code: string | null) {
    super(`Database error (${code ?? 'no code'})`);
    this.name = 'DatabaseError';
    this.code = code;
  }
}

function toDatabaseError(error: unknown): DatabaseError {
  if (error instanceof DatabaseError) return error;
  // Drizzle wraps the driver's error, which is the one with the code.
  for (const source of [error, (error as { cause?: unknown } | null)?.cause]) {
    const code = (source as { code?: unknown } | null | undefined)?.code;
    if (typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code)) {
      return new DatabaseError(code);
    }
  }
  return new DatabaseError(null);
}

async function scrubbed<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toDatabaseError(error);
  }
}

type Session = Db['_']['session'];
type Prepared = ReturnType<Session['prepareQuery']>;
type Run = (...args: unknown[]) => Promise<unknown>;

const guardedSessions = new WeakSet<object>();

/** Every query, however it was built, is prepared by its session and run from there. */
function guardSession(session: Session): void {
  if (guardedSessions.has(session)) return;
  guardedSessions.add(session);

  const prepare = session.prepareQuery.bind(session) as (
    ...args: unknown[]
  ) => Prepared;
  const guardedPrepare = (...args: unknown[]): Prepared => {
    const prepared = prepare(...args);
    const methods = prepared as unknown as Record<string, Run>;
    for (const name of ['execute', 'all', 'values']) {
      const run = methods[name]?.bind(prepared);
      if (run) methods[name] = (...params) => scrubbed(() => run(...params));
    }
    return prepared;
  };
  session.prepareQuery = guardedPrepare as Session['prepareQuery'];
}

/**
 * Makes a database, and every transaction opened on it, throw DatabaseError for
 * anything the database did wrong. What the caller's own code throws inside a
 * transaction comes out unchanged.
 */
export function guardDb(
  db: Db,
  openTransaction: Db['transaction'] = db.transaction.bind(db),
): Db {
  guardSession(db._.session);
  db.transaction = async (work, config) => {
    let thrown: { error: unknown } | undefined;
    try {
      return await openTransaction(async (tx) => {
        guardSession(tx._.session);
        try {
          return await work(tx);
        } catch (error) {
          thrown = { error };
          throw error;
        }
      }, config);
    } catch (error) {
      throw thrown && thrown.error === error ? error : toDatabaseError(error);
    }
  };
  return db;
}

/**
 * A database over a Neon pool. Drizzle's own transaction() never gives the
 * connection back when BEGIN fails, so a few bad moments would use up the pool.
 * Here a connection returns only after a clean commit; otherwise it is closed.
 */
export function openPool(pool: Pool): Db {
  // An idle connection that drops is reported by the pool, and one in use by
  // the connection itself. Unhandled, either would end the process.
  pool.on('error', () => console.error('[portal] database connection dropped'));
  pool.on('connect', (client: PoolClient) => {
    // The query that was running rejects too, so there is nothing to add here.
    client.on('error', () => undefined);
  });

  return guardDb(drizzle(pool, { schema }), async (work, config) => {
    const client = await pool.connect();
    let isClean = false;
    try {
      const result = await drizzle(client, { schema }).transaction(
        work,
        config,
      );
      isClean = true;
      return result;
    } finally {
      client.release(!isClean);
    }
  });
}
