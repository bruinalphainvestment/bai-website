import { eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Db } from '../db';
import { portalEmail } from '../db/schema';
import { makeCycle, makeViewer, PDF, question, useTestDb } from '../db/testing';
import type { Cycle, Viewer } from '../types';
import { getMine, getOrCreateDraft, saveDraft, submit } from './applications';
import { exportApplications } from './export';
import { getReadableFile, uploadFile } from './files';
import {
  getApplication,
  listApplications,
  releaseStages,
  retryEmail,
  saveReview,
  setStage,
} from './review';

vi.mock('../files/store', async () => ({
  getStore: (await import('../db/testing')).memoryStore,
}));

let db: Db;
let admin: Viewer;
let reviewer: Viewer;
beforeAll(async () => {
  db = await useTestDb();
  admin = await makeViewer(db, 'admin');
  reviewer = await makeViewer(db, 'reviewer');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function submitted(cycle: Cycle, name = 'Test Person', why = 'yes') {
  const applicant = await makeViewer(db, null, name);
  const draft = await getOrCreateDraft(applicant, cycle);
  await submit(applicant, cycle, { answers: { why }, version: 0 });
  return { applicant, id: draft?.id ?? '' };
}

/** Pretends to be the mail service. Returns what it was asked to send. */
function stubMail(respond: () => Response | Promise<Response>) {
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'account');
  vi.stubEnv('CLOUDFLARE_EMAIL_TOKEN', 'token');
  vi.stubEnv('PORTAL_EMAIL_FROM', 'portal@example.com');
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    void init;
    return respond();
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    sent: () =>
      fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body))),
  };
}

const accepted = () =>
  Response.json({ success: true, errors: [], result: { permanent_bounces: [] } });

async function emailsOf(applicationId: string) {
  return db
    .select()
    .from(portalEmail)
    .where(eq(portalEmail.applicationId, applicationId));
}

describe('reading', () => {
  it('hides drafts from officers', async () => {
    const cycle = makeCycle();
    const applicant = await makeViewer(db);
    const draft = await getOrCreateDraft(applicant, cycle);
    const id = draft?.id ?? '';
    const upload = await uploadFile(applicant, cycle, {
      questionKey: 'resume',
      filename: 'cv.pdf',
      bytes: PDF,
    });
    const fileId = upload.ok ? upload.file.id : '';
    await saveDraft(applicant, cycle, {
      answers: { why: 'draft', resume: fileId },
      version: 0,
    });

    expect(await listApplications(admin, cycle.id)).toEqual([]);
    expect(await getApplication(admin, id)).toBeNull();
    expect(await setStage(admin, id, 'accepted')).toBe(false);
    expect(
      await saveReview(admin, {
        applicationId: id,
        round: 'application',
        score: 3,
        notes: '',
      }),
    ).toBe(false);
    expect(await getReadableFile(admin, fileId)).toBeNull();
    expect(await exportApplications(admin, cycle.id)).not.toContain('draft');

    await submit(applicant, cycle, {
      answers: { why: 'final', resume: fileId },
      version: 1,
    });
    expect(await getReadableFile(reviewer, fileId)).toMatchObject({ id: fileId });

    // Edits after submitting stay private until they are submitted.
    const newer = await uploadFile(applicant, cycle, {
      questionKey: 'resume',
      filename: 'new.pdf',
      bytes: PDF,
    });
    const newerId = newer.ok ? newer.file.id : '';
    await saveDraft(applicant, cycle, {
      answers: { why: 'second thoughts', resume: newerId },
      version: 2,
    });
    const seen = await getApplication(reviewer, id);
    expect(seen?.answers).toEqual({ why: 'final', resume: fileId });
    expect(Object.keys(seen?.files ?? {})).toEqual([fileId]);
    expect(JSON.stringify(seen)).not.toContain('second thoughts');
    expect(await getReadableFile(reviewer, newerId)).toBeNull();
  });

  it('gives averages per round, and filters and sorts', async () => {
    const cycle = makeCycle();
    const ann = await submitted(cycle, 'Ann 100%');
    const bob = await submitted(cycle, 'Bob');
    for (const [viewer, score] of [[admin, 5], [reviewer, 2]] as const) {
      const review = { round: 'application', score, notes: '' } as const;
      await saveReview(viewer, { applicationId: bob.id, ...review });
    }
    // A second save replaces the first.
    await saveReview(reviewer, {
      applicationId: bob.id,
      round: 'application',
      score: 4,
      notes: 'better',
    });

    const byScore = await listApplications(reviewer, cycle.id, {
      sort: 'application',
    });
    expect(byScore.map(({ id }) => id)).toEqual([bob.id, ann.id]);
    expect(byScore[0]?.rounds.application).toEqual({
      average: 4.5,
      scores: 2,
      reviews: 2,
      mine: true,
    });
    expect(byScore[1]?.rounds.application.average).toBeNull();

    const ids = async (filters: Parameters<typeof listApplications>[2]) =>
      (await listApplications(reviewer, cycle.id, filters)).map(({ id }) => id);
    expect(await ids({ unreviewedRound: 'application' })).toEqual([ann.id]);
    expect(await ids({ search: '0%' })).toEqual([ann.id]);
    expect(await ids({ search: '%' })).toEqual([ann.id]);
    await setStage(reviewer, bob.id, 'coffeeChat');
    expect(await ids({ stage: 'coffeeChat' })).toEqual([bob.id]);
    expect(await ids({ sort: 'name' })).toEqual([ann.id, bob.id]);
  });

  it('refuses scores outside 1 to 5 and unknown stages', async () => {
    const cycle = makeCycle();
    const { id } = await submitted(cycle);
    const review = { applicationId: id, round: 'application', notes: '' } as const;
    expect(await saveReview(admin, { ...review, score: 6 })).toBe(false);
    expect(await setStage(admin, id, 'nope' as 'applied')).toBe(false);
  });
});

describe('roles', () => {
  it('keeps applicants out of every officer function', async () => {
    const cycle = makeCycle();
    const { applicant, id } = await submitted(cycle);
    const review = { applicationId: id, score: 5, notes: '' };
    const attempts = [
      listApplications(applicant, cycle.id),
      getApplication(applicant, id),
      setStage(applicant, id, 'accepted'),
      saveReview(applicant, { ...review, round: 'application' }),
      exportApplications(applicant, cycle.id),
      releaseStages(applicant, cycle, []),
    ];
    for (const attempt of attempts) {
      await expect(attempt).rejects.toThrow('Not allowed');
    }
  });

  it('lets only admins release and retry emails', async () => {
    const cycle = makeCycle();
    const { id } = await submitted(cycle);
    await setStage(reviewer, id, 'accepted');
    await expect(
      releaseStages(reviewer, cycle, [{ applicationId: id, stage: 'accepted' }]),
    ).rejects.toThrow('Not allowed');
    await expect(retryEmail(reviewer, cycle, id)).rejects.toThrow('Not allowed');
  });
});

describe('releasing', () => {
  it('shows the stage once and sends one email for a double release', async () => {
    const cycle = makeCycle();
    const { applicant, id } = await submitted(cycle, '<b>Ann</b>');
    await setStage(reviewer, id, 'rejected');
    const mail = stubMail(accepted);

    const item = { applicationId: id, stage: 'rejected' } as const;
    const results = await Promise.all([
      releaseStages(admin, cycle, [item, item]),
      releaseStages(admin, cycle, [item]),
    ]);
    expect(results.flatMap(({ released }) => released)).toEqual([id]);
    expect(results.flatMap(({ skipped }) => skipped)).toEqual([
      { applicationId: id, reason: 'alreadyReleased' },
    ]);
    expect((await getMine(applicant, cycle.id))?.releasedStage).toBe('rejected');

    expect(mail.sent()).toHaveLength(1);
    expect(mail.sent()[0]).toMatchObject({
      to: applicant.email,
      from: { address: 'portal@example.com' },
      reply_to: 'info@bruinalphainvestment.com',
      subject: 'Update on Winter',
    });
    expect(mail.sent()[0].html).toContain('&lt;b&gt;Ann&lt;/b&gt;');
    expect(mail.sent()[0].html).not.toContain('<b>');
    expect(JSON.stringify(mail.sent()[0])).not.toMatch(/reject/i);
  });

  it('skips what changed since the admin looked, drafts and other cycles', async () => {
    const cycle = makeCycle();
    const moved = await submitted(cycle);
    const elsewhere = await submitted(makeCycle());
    await setStage(admin, moved.id, 'accepted');
    await setStage(reviewer, moved.id, 'rejected');
    expect(
      await releaseStages(admin, cycle, [
        { applicationId: moved.id, stage: 'accepted' },
        { applicationId: elsewhere.id, stage: 'applied' },
        { applicationId: 'nonsense', stage: 'applied' },
      ]),
    ).toEqual({
      released: [],
      skipped: [
        { applicationId: moved.id, reason: 'changed' },
        { applicationId: elsewhere.id, reason: 'missing' },
        { applicationId: 'nonsense', reason: 'missing' },
      ],
    });
    expect((await getMine(moved.applicant, cycle.id))?.releasedStage).toBe('applied');
  });

  it.each([
    [
      'failed',
      () =>
        Response.json(
          { success: false, errors: [{ code: 10203, message: 'x' }], result: null },
          { status: 403 },
        ),
    ],
    ['unknown', () => new Response('gateway', { status: 502 })],
    ['unknown', () => Promise.reject(new DOMException('slow', 'TimeoutError'))],
  ] as const)('records %s, still releases, and lets an admin retry', async (status, respond) => {
    const cycle = makeCycle();
    const { applicant, id } = await submitted(cycle);
    await setStage(admin, id, 'coffeeChat');
    stubMail(respond);
    const item = { applicationId: id, stage: 'coffeeChat' } as const;
    expect((await releaseStages(admin, cycle, [item])).released).toEqual([id]);
    expect((await getMine(applicant, cycle.id))?.releasedStage).toBe('coffeeChat');
    const email = (await emailsOf(id)).find(({ kind }) => kind !== 'received');
    expect(email?.status).toBe(status);
    expect(email?.error).toBeTruthy();

    const mail = stubMail(accepted);
    expect(await retryEmail(admin, makeCycle(), email?.id ?? '')).toBeNull();
    expect(await retryEmail(admin, cycle, email?.id ?? '')).toBe('sent');
    expect(await retryEmail(admin, cycle, email?.id ?? '')).toBeNull();
    expect(mail.sent()).toHaveLength(1);
  });

  it('counts a permanent bounce as failed', async () => {
    const cycle = makeCycle();
    const applicant = await makeViewer(db);
    const draft = await getOrCreateDraft(applicant, cycle);
    stubMail(() =>
      Response.json({
        success: true,
        errors: [],
        result: { permanent_bounces: [applicant.email.toUpperCase()] },
      }),
    );
    const input = { answers: { why: 'yes' }, version: 0 };
    expect(await submit(applicant, cycle, input)).toMatchObject({ ok: true });
    expect(await emailsOf(draft?.id ?? '')).toMatchObject([
      { status: 'failed', error: 'permanent bounce' },
    ]);
  });

  it('does not resend an unknown email when the applicant submits again', async () => {
    const cycle = makeCycle();
    const applicant = await makeViewer(db);
    await getOrCreateDraft(applicant, cycle);
    stubMail(() => new Response('?', { status: 500 }));
    await submit(applicant, cycle, { answers: { why: 'a' }, version: 0 });
    const mail = stubMail(accepted);
    await submit(applicant, cycle, { answers: { why: 'b' }, version: 1 });
    expect(mail.sent()).toEqual([]);
  });
});

describe('export', () => {
  it('disarms formulas in names, answers and question labels', async () => {
    const cycle = makeCycle({
      sections: [
        {
          key: 'a',
          title: 'A',
          description: null,
          questions: [question('why', { label: '+label' })],
        },
      ],
    });
    await submitted(cycle, '@SUM(A1)', '=HYPERLINK("https://example.com","x")');
    const csv = await exportApplications(reviewer, cycle.id);
    expect(csv).toContain(`"'@SUM(A1)"`);
    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"",""x"")"`);
    expect(csv).toContain(`"'+label"`);
    expect(csv).not.toMatch(/(^|,)"?[=+@-]/m);
  });
});
