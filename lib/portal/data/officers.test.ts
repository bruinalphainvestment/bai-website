import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '../db';
import { portalEvent, portalOfficer } from '../db/schema';
import { makeViewer, useTestDb } from '../db/testing';
import type { OfficerRole } from '../types';
import { addOfficer, listOfficers, removeOfficer } from './officers';

let db: Db;
beforeEach(async () => {
  db = await useTestDb();
});
afterEach(() => vi.unstubAllEnvs());

async function makeOfficer(role: OfficerRole) {
  const viewer = await makeViewer(db, role);
  await db
    .insert(portalOfficer)
    .values({ email: viewer.email, role, addedBy: 'setup' });
  return viewer;
}

describe('officers', () => {
  it('are managed by admins only', async () => {
    const reviewer = await makeOfficer('reviewer');
    const input = { email: 'x@example.com', role: 'admin' } as const;
    for (const attempt of [
      listOfficers(reviewer),
      addOfficer(reviewer, input),
      removeOfficer(reviewer, reviewer.email),
    ]) {
      await expect(attempt).rejects.toThrow('Not allowed');
    }
  });

  it('are added with a normalized email, updated and removed', async () => {
    const admin = await makeOfficer('admin');
    await addOfficer(admin, { email: ' New@Example.com ', role: 'reviewer' });
    await addOfficer(admin, {
      email: 'new@example.com',
      role: 'admin',
      name: 'New',
    });
    expect(await listOfficers(admin)).toContainEqual({
      email: 'new@example.com',
      name: 'New',
      role: 'admin',
      addedBy: admin.email,
      isFixed: false,
    });
    expect(await removeOfficer(admin, 'NEW@example.com')).toEqual({ ok: true });
    expect(await removeOfficer(admin, 'new@example.com')).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(await addOfficer(admin, { email: 'nope', role: 'admin' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    const events = await db
      .select()
      .from(portalEvent)
      .where(eq(portalEvent.actor, admin.email));
    expect(events.map(({ type }) => type).sort()).toEqual([
      'officerAdd',
      'officerAdd',
      'officerRemove',
    ]);
  });

  it('cannot remove or demote themselves', async () => {
    const admin = await makeOfficer('admin');
    await makeOfficer('admin');
    const refused = { ok: false, reason: 'self' };
    expect(await removeOfficer(admin, admin.email)).toEqual(refused);
    expect(
      await addOfficer(admin, { email: admin.email, role: 'reviewer' }),
    ).toEqual(refused);
  });

  it('always keep an admin when two remove each other at once', async () => {
    const a = await makeOfficer('admin');
    const b = await makeOfficer('admin');
    const results = await Promise.allSettled([
      removeOfficer(a, b.email),
      removeOfficer(b, a.email),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(await db.select().from(portalOfficer)).toHaveLength(1);
  });

  it('from the environment cannot be changed', async () => {
    vi.stubEnv('PORTAL_ADMIN_EMAILS', 'Boss@example.com, ');
    const admin = await makeOfficer('admin');
    expect((await listOfficers(admin))[0]).toMatchObject({
      email: 'boss@example.com',
      isFixed: true,
    });
    const refused = { ok: false, reason: 'fixed' };
    expect(await removeOfficer(admin, 'boss@example.com')).toEqual(refused);
  });
});
