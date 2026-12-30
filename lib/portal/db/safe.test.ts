import { EventEmitter } from 'node:events';
import { inspect } from 'node:util';

import { Pool, type PoolClient } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Db } from '.';
import { getOrCreateDraft } from '../data/applications';
import { saveReview } from '../data/review';
import { DatabaseError, openPool } from './safe';
import { portalOfficer } from './schema';
import { fromOnePage, makeCycle, makeViewer, useTestDb } from './testing';

afterEach(() => vi.restoreAllMocks());

async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a failure');
    },
    (error: unknown) => error,
  );
}

describe('errors from the database', () => {
  let db: Db;
  beforeAll(async () => {
    db = await useTestDb();
  });

  it('never hold what a data function was saving', async () => {
    const ghost = {
      ...(await makeViewer(db)),
      userId: 'no-such-user',
      email: 'secret-address@example.com',
      name: 'Secret Name',
    };
    const error = await failure(getOrCreateDraft(ghost, makeCycle()));
    expect(error).toBeInstanceOf(DatabaseError);
    // Foreign key violation. `inspect` is what the console prints.
    expect(error).toMatchObject({ code: '23503' });
    expect(error).not.toHaveProperty('cause');
    expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(
      /secret/i,
    );
  });

  it('are scrubbed inside a transaction too', async () => {
    const officer = await makeViewer(db, 'reviewer');
    await db.execute(sql`alter table portal_application rename to hidden`);
    try {
      const error = await failure(
        saveReview(
          officer,
          fromOnePage({
            applicationId: officer.userId,
            round: 'application',
            score: 1,
            notes: 'secret note',
          }),
        ),
      );
      expect(error).toMatchObject({ name: 'DatabaseError', code: '42P01' });
      expect(inspect(error)).not.toContain(officer.userId);
    } finally {
      await db.execute(sql`alter table hidden rename to portal_application`);
    }
  });

  it('are scrubbed in every kind of query, nested transactions included', async () => {
    const bad = {
      email: 'secret@example.com',
      role: 'x' as 'admin',
      addedBy: 'secret',
    };
    const attempts = [
      db.insert(portalOfficer).values(bad).then(),
      db.execute(sql`select ${'secret'}::int`),
      db.transaction((tx) => tx.insert(portalOfficer).values(bad)),
      db.transaction((tx) =>
        tx.transaction((inner) => inner.insert(portalOfficer).values(bad)),
      ),
    ];
    for (const attempt of attempts) {
      const error = await failure(attempt);
      expect(error).toBeInstanceOf(DatabaseError);
      expect(inspect(error, { showHidden: true })).not.toContain('secret');
    }
  });

  it('leave alone what the caller throws in a transaction', async () => {
    const mine = new Error('mine');
    expect(
      await failure(
        db.transaction(async () => {
          throw mine;
        }),
      ),
    ).toBe(mine);
  });
});

describe('the pool', () => {
  /** A pool whose connections answer from `query` instead of a server. */
  function fakePool(query: (text: string) => unknown) {
    const pool = new Pool({ connectionString: 'postgres://u:p@127.0.0.1/x' });
    const client = Object.assign(new EventEmitter(), {
      release: vi.fn(),
      query: vi.fn(async (config: { text: string }) => {
        await query(config.text);
        return { rows: [], rowCount: 0 };
      }),
    });
    vi.spyOn(pool, 'connect').mockImplementation(
      (async () => client as unknown as PoolClient) as Pool['connect'],
    );
    const db = openPool(pool);
    return { pool, client, db };
  }

  it('gives a connection back after a commit', async () => {
    const { client, db } = fakePool(() => undefined);
    await db.transaction((tx) => tx.execute(sql`select 1`));
    const texts = client.query.mock.calls.map(([{ text }]) => text.trim());
    expect(texts).toEqual(['begin', 'select 1', 'commit']);
    expect(client.release.mock.calls).toEqual([[false]]);
  });

  it.each(['begin', 'select', 'commit', 'rollback'])(
    'closes the connection when %s fails',
    async (step) => {
      const { client, db } = fakePool((text) => {
        const fails =
          text.startsWith(step) ||
          (step === 'rollback' && text.startsWith('select'));
        if (fails)
          throw Object.assign(new Error('secret host'), { code: 'ECONNRESET' });
      });
      const error = await failure(
        db.transaction((tx) => tx.execute(sql`select 1`)),
      );
      expect(error).toMatchObject({
        name: 'DatabaseError',
        code: 'ECONNRESET',
      });
      expect(inspect(error)).not.toContain('secret');
      expect(client.release.mock.calls).toEqual([[true]]);
    },
  );

  it('scrubs a connection that could not be opened', async () => {
    const { pool, db } = fakePool(() => undefined);
    vi.spyOn(pool, 'connect').mockRejectedValue(
      new Error('secret host') as never,
    );
    const error = await failure(db.transaction(async () => undefined));
    expect(error).toBeInstanceOf(DatabaseError);
    expect(inspect(error)).not.toContain('secret');
  });

  it('survives a connection dropping, in use or idle', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { pool, client } = fakePool(() => undefined);
    // An EventEmitter throws on an 'error' nobody listens to.
    expect(() => client.emit('error', new Error('before'))).toThrow('before');
    pool.emit('connect', client as unknown as PoolClient);
    expect(() => client.emit('error', new Error('secret'))).not.toThrow();
    expect(() =>
      pool.emit('error', new Error('secret'), client as unknown as PoolClient),
    ).not.toThrow();
    expect(inspect(log.mock.calls)).not.toContain('secret');
  });
});
