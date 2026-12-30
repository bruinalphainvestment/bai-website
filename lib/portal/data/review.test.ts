import { randomUUID } from 'node:crypto';

import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { parseFilters, type Filters } from '@/app/apply/review/_lib/address';
import { selectItems } from '@/app/apply/review/_lib/list';
import { loadList } from '@/app/apply/review/_lib/load';

import type { OfficerViewer } from '../access';
import type { Db } from '../db';
import { portalApplication, portalEmail, portalEvent } from '../db/schema';
import {
  fromOnePage,
  makeCycle,
  makeViewer,
  PDF,
  question,
  useTestDb,
} from '../db/testing';

import type { Cycle, Stage, Viewer } from '../types';
import { getApplication, listApplications, listFacts } from './applicants';
import { getMine, getOrCreateDraft, saveDraft, submit } from './applications';
import { exportApplications } from './export';
import { getReadableFile, uploadFile } from './files';
import { releaseStages, resendUndelivered, retryEmail } from './release';
import { saveReview, setStage, setStages } from './review';

vi.mock('../files/store', async () => ({
  getStore: (await import('../db/testing')).memoryStore,
}));
/** What is in Sanity. Most tests need nothing there. */
const published = new Map<string, Cycle>();
vi.mock('../form/load', () => ({
  loadCycle: async (id: string) => published.get(id) ?? null,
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
  const id = draft?.id ?? '';
  // As on the real site. No mail service is set up here yet.
  await db
    .update(portalEmail)
    .set({ status: 'sent' })
    .where(eq(portalEmail.applicationId, id));
  return { applicant, id };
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
  Response.json({
    success: true,
    errors: [],
    result: { permanent_bounces: [] },
  });

async function emailsOf(applicationId: string) {
  return db
    .select()
    .from(portalEmail)
    .where(eq(portalEmail.applicationId, applicationId));
}

const stageOf = async (id: string) => (await getApplication(admin, id))?.stage;

/** `setStage` by an officer who has just opened the page. */
const moveTo = async (viewer: Viewer, id: string, to: Stage) =>
  setStage(
    viewer,
    { applicationId: id, stage: (await stageOf(id)) ?? 'applied' },
    to,
  );

/** What `setStage` says about an application the officer may not move. */
const isMissing = { ok: false, reason: 'missing' };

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
    expect(await moveTo(admin, id, 'accepted')).toEqual(isMissing);
    expect(
      await saveReview(
        admin,
        fromOnePage({
          applicationId: id,
          round: 'application',
          score: 3,
          notes: '',
        }),
      ),
    ).toEqual({ ok: false, reason: 'missing' });
    expect(await getReadableFile(admin, fileId)).toBeNull();
    expect(await exportApplications(admin, cycle.id)).not.toContain('draft');

    await submit(applicant, cycle, {
      answers: { why: 'final', resume: fileId },
      version: 1,
    });
    expect(await getReadableFile(reviewer, fileId)).toMatchObject({
      id: fileId,
    });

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
    for (const [viewer, score] of [
      [admin, 5],
      [reviewer, 2],
    ] as const) {
      const review = { round: 'application', score, notes: '' } as const;
      await saveReview(
        viewer,
        fromOnePage({ applicationId: bob.id, ...review }),
      );
    }
    // A second save replaces the first.
    await saveReview(
      reviewer,
      fromOnePage({
        applicationId: bob.id,
        round: 'application',
        score: 4,
        notes: 'better',
      }),
    );

    const items = await listApplications(reviewer, cycle.id);
    const roundOf = (person: { id: string }) =>
      items.find(({ id }) => id === person.id)?.rounds.application;
    expect(roundOf(bob)).toEqual({ average: 4.5, scores: 2, myScore: 4 });
    expect(roundOf(ann)?.average).toBeNull();

    const ids = async (filters: Partial<Filters>, query?: string) => {
      const list = await loadList(reviewer as OfficerViewer, cycle.id, {
        showAverages: false,
      });
      const all = parseFilters(new URLSearchParams());
      return selectItems(list, { ...all, ...filters }, query).map(
        ({ id }) => id,
      );
    };
    expect(await ids({ sort: 'average' })).toEqual([bob.id, ann.id]);
    expect(await ids({ sort: 'myScore' })).toEqual([bob.id, ann.id]);
    expect(await ids({ unscored: true })).toEqual([ann.id]);
    expect(await ids({}, '0%')).toEqual([ann.id]);
    expect(await ids({}, '%')).toEqual([ann.id]);
    await moveTo(reviewer, bob.id, 'coffeeChat');
    expect(await ids({ stage: 'coffeeChat' })).toEqual([bob.id]);
    expect(await ids({ sort: 'name' })).toEqual([ann.id, bob.id]);
    // His next round has no score yet.
    expect(await ids({ unscored: true, sort: 'name' })).toEqual([
      ann.id,
      bob.id,
    ]);
  });

  it('lists the marked answers that were submitted, and no others', async () => {
    const cycle = makeCycle({
      sections: [
        {
          key: 'about',
          title: 'About you',
          description: null,
          questions: [
            question('year', { showInList: true }),
            question('why'),
            question('majors', { type: 'multiChoice', showInList: true }),
          ],
        },
      ],
    });
    const applicant = await makeViewer(db);
    await getOrCreateDraft(applicant, cycle);
    const answers = { year: 'Junior', why: 'secret essay' };
    await submit(applicant, cycle, { answers, version: 0 });
    await saveDraft(applicant, cycle, {
      answers: { ...answers, year: 'Only a draft' },
      version: 1,
    });

    const load = (sections?: Cycle['sections']) =>
      loadList(reviewer as OfficerViewer, cycle.id, {
        showAverages: false,
        sections,
      });
    const [item] = await load(cycle.sections);
    expect(item?.facts).toBe('Junior');
    expect(JSON.stringify(item)).not.toContain('secret essay');
    expect((await load())[0]?.facts).toBe('');
    // To an officer who applied, not even the facts are there.
    const own = { ...applicant, officer: 'reviewer' as const };
    expect(await listFacts(own, cycle.id, cycle.sections)).toEqual(new Map());
  });

  it('refuses scores outside 1 to 5 and unknown stages', async () => {
    const cycle = makeCycle();
    const { id } = await submitted(cycle);
    const review = {
      applicationId: id,
      round: 'application',
      notes: '',
    } as const;
    expect(
      await saveReview(admin, fromOnePage({ ...review, score: 6 })),
    ).toEqual({ ok: false, reason: 'invalid' });
    expect(await moveTo(admin, id, 'nope' as 'applied')).toEqual(isMissing);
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
      setStage(applicant, { applicationId: id, stage: 'applied' }, 'accepted'),
      setStages(
        applicant,
        cycle.id,
        [{ applicationId: id, stage: 'applied' }],
        'accepted',
      ),
      listFacts(applicant, cycle.id, cycle.sections),
      saveReview(applicant, fromOnePage({ ...review, round: 'application' })),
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
    await moveTo(reviewer, id, 'accepted');
    await expect(
      releaseStages(reviewer, cycle, [
        { applicationId: id, stage: 'accepted' },
      ]),
    ).rejects.toThrow('Not allowed');
    await expect(retryEmail(reviewer, cycle, id)).rejects.toThrow(
      'Not allowed',
    );
  });
});

const movesOf = async (id: string) =>
  ((await getApplication(admin, id))?.events ?? [])
    .filter(({ type }) => type === 'stage')
    .map(({ actor, data }) => ({ actor, data }));

it('moves an applicant only from the stage the officer saw', async () => {
  const { id } = await submitted(makeCycle());
  expect(
    await setStage(
      admin,
      { applicationId: id, stage: 'applied' },
      'finalRound',
    ),
  ).toEqual({
    ok: true,
  });
  expect(
    await setStage(
      reviewer,
      { applicationId: id, stage: 'applied' },
      'rejected',
    ),
  ).toEqual({
    ok: false,
    reason: 'changed',
    stage: 'finalRound',
  });
  expect(await stageOf(id)).toBe('finalRound');
  // Already where this officer wants it.
  expect(
    await setStage(
      reviewer,
      { applicationId: id, stage: 'applied' },
      'finalRound',
    ),
  ).toEqual({
    ok: true,
  });
  expect(await movesOf(id)).toEqual([
    { actor: admin.email, data: { from: 'applied', to: 'finalRound' } },
  ]);
  expect(
    await setStage(
      reviewer,
      { applicationId: id, stage: 'finalRound' },
      'rejected',
    ),
  ).toEqual({
    ok: true,
  });
});

describe('moving several applicants', () => {
  it('moves them as one move each would, and tells no applicant', async () => {
    const cycle = makeCycle();
    const bob = await submitted(cycle, 'Bob');
    await moveTo(admin, bob.id, 'coffeeChat');
    // After Bob, so that his two moves don't share a millisecond.
    const ann = await submitted(cycle, 'Ann');
    const mail = stubMail(accepted);

    expect(
      await setStages(
        reviewer,
        cycle.id,
        [
          { applicationId: ann.id, stage: 'applied' },
          { applicationId: bob.id, stage: 'coffeeChat' },
        ],
        'finalRound',
      ),
    ).toEqual({ moved: [ann.id, bob.id], skipped: [] });

    expect(await movesOf(ann.id)).toEqual([
      { actor: reviewer.email, data: { from: 'applied', to: 'finalRound' } },
    ]);
    expect((await movesOf(bob.id))[0]).toEqual({
      actor: reviewer.email,
      data: { from: 'coffeeChat', to: 'finalRound' },
    });
    expect((await getMine(ann.applicant, cycle.id))?.releasedStage).toBe(
      'applied',
    );
    expect(mail.sent()).toEqual([]);
    expect((await emailsOf(ann.id)).map(({ kind }) => kind)).toEqual([
      'received',
    ]);
  });

  it('leaves alone what the officer may not move or did not see', async () => {
    const cycle = makeCycle();
    const own = await makeViewer(db, 'reviewer');
    const ownDraft = await getOrCreateDraft(own, cycle);
    await submit(own, cycle, { answers: { why: 'own' }, version: 0 });
    const ownId = ownDraft?.id ?? '';
    const unsubmitted =
      (await getOrCreateDraft(await makeViewer(db), cycle))?.id ?? '';
    const elsewhere = await submitted(makeCycle());
    const changed = await submitted(cycle);
    await moveTo(admin, changed.id, 'rejected');
    const already = await submitted(cycle);
    await moveTo(admin, already.id, 'coffeeChat');

    const ids = [
      ownId,
      unsubmitted,
      elsewhere.id,
      'nonsense',
      changed.id,
      already.id,
    ];
    expect(
      await setStages(
        own,
        cycle.id,
        ids.map((applicationId) => ({ applicationId, stage: 'applied' })),
        'coffeeChat',
      ),
    ).toEqual({
      moved: [already.id],
      skipped: [
        { applicationId: ownId, reason: 'missing' },
        { applicationId: unsubmitted, reason: 'missing' },
        { applicationId: elsewhere.id, reason: 'missing' },
        { applicationId: 'nonsense', reason: 'missing' },
        { applicationId: changed.id, reason: 'changed' },
      ],
    });
    expect(await stageOf(ownId)).toBe('applied');
    expect(await stageOf(elsewhere.id)).toBe('applied');
    expect(await stageOf(changed.id)).toBe('rejected');
    // It was there already, so nothing is added to its history.
    expect(await movesOf(already.id)).toHaveLength(1);
    expect(await setStages(own, cycle.id, [], 'accepted')).toEqual({
      moved: [],
      skipped: [],
    });
  });
});

describe('releasing', () => {
  it('shows the stage once and sends one email for a double release', async () => {
    const cycle = makeCycle();
    const { applicant, id } = await submitted(cycle, '<b>Ann</b>');
    await moveTo(reviewer, id, 'rejected');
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
    expect((await getMine(applicant, cycle.id))?.releasedStage).toBe(
      'rejected',
    );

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
    await moveTo(admin, moved.id, 'accepted');
    await moveTo(reviewer, moved.id, 'rejected');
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
    expect((await getMine(moved.applicant, cycle.id))?.releasedStage).toBe(
      'applied',
    );
  });

  it.each([
    [
      'failed',
      () =>
        Response.json(
          {
            success: false,
            errors: [{ code: 10203, message: 'x' }],
            result: null,
          },
          { status: 403 },
        ),
    ],
    ['unknown', () => new Response('gateway', { status: 502 })],
    ['unknown', () => Promise.reject(new DOMException('slow', 'TimeoutError'))],
  ] as const)(
    'records %s, still releases, and lets an admin retry',
    async (status, respond) => {
      const cycle = makeCycle();
      const { applicant, id } = await submitted(cycle);
      await moveTo(admin, id, 'coffeeChat');
      stubMail(respond);
      const item = { applicationId: id, stage: 'coffeeChat' } as const;
      expect((await releaseStages(admin, cycle, [item])).released).toEqual([
        id,
      ]);
      expect((await getMine(applicant, cycle.id))?.releasedStage).toBe(
        'coffeeChat',
      );
      const email = (await emailsOf(id)).find(
        ({ kind }) => kind !== 'received',
      );
      expect(email?.status).toBe(status);
      expect(email?.error).toBeTruthy();

      const mail = stubMail(accepted);
      expect(await retryEmail(admin, makeCycle(), email?.id ?? '')).toBeNull();
      expect(await retryEmail(admin, cycle, email?.id ?? '')).toBe('sent');
      expect(await retryEmail(admin, cycle, email?.id ?? '')).toBeNull();
      expect(mail.sent()).toHaveLength(1);
    },
  );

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
      { status: 'failed', error: 'the address rejected the email' },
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

describe('undelivered emails', () => {
  /** Releases `count` applications, with the mail service answering `respond`. */
  async function release(count: number, respond: () => Response) {
    const cycle = makeCycle();
    const ids: string[] = [];
    for (let index = 0; index < count; index++) {
      const { id } = await submitted(cycle);
      await moveTo(admin, id, 'coffeeChat');
      ids.push(id);
    }
    const mail = stubMail(respond);
    await releaseStages(
      admin,
      cycle,
      ids.map((applicationId) => ({ applicationId, stage: 'coffeeChat' })),
    );
    return { cycle, ids, mail };
  }
  const statuses = async (cycle: Cycle) =>
    (await listApplications(admin, cycle.id)).map(
      ({ updateEmail }) => updateEmail?.status ?? null,
    );
  const refused = () =>
    Response.json(
      { success: false, errors: [{ code: 10002 }] },
      { status: 500 },
    );

  it('show in the list for the released stage only', async () => {
    const cycle = makeCycle();
    const { id } = await submitted(cycle);
    expect(await statuses(cycle)).toEqual([null]);
    await moveTo(admin, id, 'coffeeChat');
    expect(await statuses(cycle)).toEqual([null]);
    stubMail(refused);
    await releaseStages(admin, cycle, [
      { applicationId: id, stage: 'coffeeChat' },
    ]);
    expect(await statuses(cycle)).toEqual(['failed']);
    expect((await getApplication(admin, id))?.updateEmail?.status).toBe(
      'failed',
    );
    await moveTo(admin, id, 'finalRound');
    stubMail(accepted);
    await releaseStages(admin, cycle, [
      { applicationId: id, stage: 'finalRound' },
    ]);
    expect(await statuses(cycle)).toEqual(['sent']);
    // The old stage's failure is history: nobody needs that email now.
    expect(await resendUndelivered(admin, cycle)).toEqual({ requeued: 0 });
  });

  it('go out again when a wrong decision is corrected back', async () => {
    const { cycle, ids } = await release(1, accepted);
    const id = ids[0] ?? '';
    const mail = stubMail(accepted);
    await moveTo(admin, id, 'rejected');
    await releaseStages(admin, cycle, [
      { applicationId: id, stage: 'rejected' },
    ]);
    await moveTo(admin, id, 'coffeeChat');
    await releaseStages(admin, cycle, [
      { applicationId: id, stage: 'coffeeChat' },
    ]);
    expect(mail.sent()).toHaveLength(2);
    expect(await statuses(cycle)).toEqual(['sent']);
  });

  it('read unknown, not sending, once an attempt was cut off', async () => {
    const { cycle, ids } = await release(1, accepted);
    await db
      .update(portalEmail)
      .set({
        status: 'sending',
        attemptedAt: new Date(Date.now() - 3 * 60 * 1000),
      })
      .where(
        and(
          eq(portalEmail.applicationId, ids[0] ?? ''),
          eq(portalEmail.kind, 'update:coffeeChat'),
        ),
      );
    expect(await statuses(cycle)).toEqual(['unknown']);
    const detail = await getApplication(admin, ids[0] ?? '');
    expect(detail?.emails.find(({ kind }) => kind !== 'received')?.status).toBe(
      'unknown',
    );
    const mail = stubMail(accepted);
    expect(await resendUndelivered(admin, cycle)).toEqual({ requeued: 0 });
    expect(mail.sent()).toEqual([]);
    const emailId = detail?.updateEmail?.id ?? '';
    expect(await retryEmail(admin, cycle, emailId)).toBe('sent');
  });

  it('go out once each when two admins press resend together', async () => {
    const { cycle, ids } = await release(6, refused);
    const otherAdmin = await makeViewer(db, 'admin');
    const mail = stubMail(accepted);
    await Promise.all([
      resendUndelivered(admin, cycle),
      resendUndelivered(otherAdmin, cycle),
    ]);
    const recipients = mail.sent().map(({ to }) => to);
    expect(recipients).toHaveLength(ids.length);
    expect(new Set(recipients).size).toBe(ids.length);
    expect(new Set(await statuses(cycle))).toEqual(new Set(['sent']));
    await expect(resendUndelivered(reviewer, cycle)).rejects.toThrow(
      'Not allowed',
    );
  });

  it('are picked up by status: never unknown, sent or still sending', async () => {
    const { cycle, ids } = await release(7, accepted);
    const old = new Date(Date.now() - 3 * 60 * 1000);
    const states = [
      ['queued', null, true],
      ['failed', old, true],
      ['skipped', old, true],
      ['sending', old, false],
      ['sending', new Date(), false],
      ['unknown', old, false],
      ['sent', old, false],
    ] as const;
    const expected = [];
    for (const [index, [status, attemptedAt, isResent]] of states.entries()) {
      const [row] = await db
        .update(portalEmail)
        .set({ status, attemptedAt })
        .where(
          and(
            eq(portalEmail.applicationId, ids[index] ?? ''),
            eq(portalEmail.kind, 'update:coffeeChat'),
          ),
        )
        .returning();
      if (isResent) expected.push(row?.to);
    }
    const mail = stubMail(accepted);
    expect(await resendUndelivered(admin, cycle)).toEqual({ requeued: 3 });
    expect(
      mail
        .sent()
        .map(({ to }) => to)
        .sort(),
    ).toEqual(expected.sort());
  });

  it('include the confirmation, by the same rules', async () => {
    const cycle = makeCycle();
    const old = new Date(Date.now() - 3 * 60 * 1000);
    const states = [
      ['queued', true],
      ['failed', true],
      ['skipped', true],
      ['sending', false],
      ['unknown', false],
      ['sent', false],
    ] as const;
    const expected = [];
    const ids: string[] = [];
    for (const [status, isResent] of states) {
      const { applicant, id } = await submitted(cycle);
      await db
        .update(portalEmail)
        .set({ status, attemptedAt: old })
        .where(eq(portalEmail.applicationId, id));
      if (isResent) expected.push(applicant.email);
      ids.push(id);
    }
    const shown = async () => {
      const items = await listApplications(admin, cycle.id);
      return ids.map(
        (id) => items.find((item) => item.id === id)?.receivedEmail?.status,
      );
    };
    expect(await shown()).toEqual([
      'queued',
      'failed',
      'skipped',
      'unknown',
      'unknown',
      'sent',
    ]);
    const [first] = await emailsOf(ids[0] ?? '');
    expect((await getApplication(admin, ids[0] ?? ''))?.receivedEmail).toEqual({
      id: first?.id,
      status: 'queued',
    });

    const mail = stubMail(accepted);
    expect(await resendUndelivered(admin, cycle)).toEqual({ requeued: 3 });
    expect(
      mail
        .sent()
        .map(({ to }) => to)
        .sort(),
    ).toEqual(expected.sort());
    expect(mail.sent()[0].subject).toBe('Got it, Test Person');
    expect(await shown()).toEqual([
      'sent',
      'sent',
      'sent',
      'unknown',
      'unknown',
      'sent',
    ]);
  });

  it('count as failed once they were left in the queue', async () => {
    const busy = () =>
      new Response(null, { status: 429, headers: { 'Retry-After': '3600' } });
    const { cycle, ids } = await release(1, busy);
    const id = ids[0] ?? '';
    const waitLong = () =>
      db
        .update(portalEmail)
        .set({ queuedAt: new Date(Date.now() - 3 * 60 * 1000) })
        .where(eq(portalEmail.applicationId, id));
    expect(await statuses(cycle)).toEqual(['queued']);
    await waitLong();
    expect(await statuses(cycle)).toEqual(['failed']);
    const detail = await getApplication(admin, id);
    expect(detail?.emails.map(({ status }) => status).sort()).toEqual([
      'failed',
      'sent',
    ]);

    // Pressing the button, or a new release, starts the wait again.
    expect(await resendUndelivered(admin, cycle)).toEqual({ requeued: 1 });
    expect(await statuses(cycle)).toEqual(['queued']);
    await waitLong();
    await moveTo(admin, id, 'rejected');
    await releaseStages(admin, cycle, [
      { applicationId: id, stage: 'rejected' },
    ]);
    await moveTo(admin, id, 'coffeeChat');
    await releaseStages(admin, cycle, [
      { applicationId: id, stage: 'coffeeChat' },
    ]);
    expect(await statuses(cycle)).toEqual(['queued']);
  });

  it('wait and go on when the mail service throttles', async () => {
    let calls = 0;
    const { cycle, mail } = await release(8, () =>
      ++calls <= 3 ? new Response(null, { status: 429 }) : accepted(),
    );
    expect(await statuses(cycle)).toEqual(Array(8).fill('sent'));
    expect(mail.sent().length).toBeLessThanOrEqual(8 + 3);
  });

  it('stay visibly queued when there is no time to wait', async () => {
    const { cycle, mail } = await release(
      8,
      () =>
        new Response(null, { status: 429, headers: { 'Retry-After': '3600' } }),
    );
    expect(await statuses(cycle)).toEqual(Array(8).fill('queued'));
    expect(mail.sent().length).toBeLessThanOrEqual(5);
    stubMail(accepted);
    expect(await resendUndelivered(admin, cycle)).toEqual({ requeued: 8 });
    expect(await statuses(cycle)).toEqual(Array(8).fill('sent'));
  });

  it('take the same few queries however many are released', async () => {
    const queriesFor = async (count: number) => {
      const cycle = makeCycle();
      const items = [];
      for (let index = 0; index < count; index++) {
        const { id } = await submitted(cycle);
        await moveTo(admin, id, 'accepted');
        items.push({ applicationId: id, stage: 'accepted' } as const);
      }
      let queries = 0;
      const transaction = db.transaction.bind(db);
      const spy = vi.spyOn(db, 'transaction');
      spy.mockImplementationOnce((work, config) =>
        transaction((tx) => {
          const { session } = tx._;
          const prepare = session.prepareQuery.bind(session);
          session.prepareQuery = ((...args: Parameters<typeof prepare>) => {
            queries++;
            return prepare(...args);
          }) as typeof session.prepareQuery;
          return work(tx);
        }, config),
      );
      const { released } = await releaseStages(admin, cycle, items);
      spy.mockRestore();
      expect(released).toHaveLength(count);
      return queries;
    };
    const few = await queriesFor(1);
    expect(few).toBeGreaterThan(0);
    expect(await queriesFor(12)).toBe(few);
  });
});

describe('an officer who also applied', () => {
  it('finds no trace of their own application', async () => {
    const cycle = makeCycle();
    const own = await makeViewer(db, 'admin', 'Own Name');
    const draft = await getOrCreateDraft(own, cycle);
    const id = draft?.id ?? '';
    const upload = await uploadFile(own, cycle, {
      questionKey: 'resume',
      filename: 'cv.pdf',
      bytes: PDF,
    });
    const fileId = upload.ok ? upload.file.id : '';
    await submit(own, cycle, {
      answers: { why: 'own words', resume: fileId },
      version: 0,
    });
    const other = await submitted(cycle, 'Someone Else');

    // Another admin moves and releases it; the email fails.
    await moveTo(admin, id, 'accepted');
    stubMail(() => new Response(null, { status: 400 }));
    await releaseStages(admin, cycle, [
      { applicationId: id, stage: 'accepted' },
    ]);
    await moveTo(admin, id, 'rejected');
    const email = (await emailsOf(id)).find(({ kind }) => kind !== 'received');
    expect(email?.status).toBe('failed');
    const before = await getApplication(admin, id);
    const mail = stubMail(accepted);

    expect(
      (await listApplications(own, cycle.id)).map((item) => item.id),
    ).toEqual([other.id]);
    expect(await getApplication(own, id)).toBeNull();
    const review = {
      applicationId: id,
      round: 'finalRound',
      score: 5,
      notes: 'me',
    } as const;
    expect(await saveReview(own, fromOnePage(review))).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(await moveTo(own, id, 'accepted')).toEqual(isMissing);
    expect(
      await releaseStages(own, cycle, [
        { applicationId: id, stage: 'rejected' },
      ]),
    ).toEqual({
      released: [],
      skipped: [{ applicationId: id, reason: 'missing' }],
    });
    expect(await retryEmail(own, cycle, email?.id ?? '')).toBeNull();
    expect(await resendUndelivered(own, cycle)).toEqual({ requeued: 0 });
    const csv = await exportApplications(own, cycle.id);
    expect(csv).toContain('Someone Else');
    expect(csv).not.toMatch(/Own Name|own words/);

    expect(mail.sent()).toEqual([]);
    expect(await getApplication(admin, id)).toEqual(before);
    expect((await getMine(own, cycle.id))?.releasedStage).toBe('accepted');
    // It stays theirs as an applicant, and other officers can read it.
    expect(await getReadableFile(own, fileId)).toMatchObject({ id: fileId });
    expect(await getReadableFile(reviewer, fileId)).toMatchObject({
      id: fileId,
    });
  });
});

describe('the history of an application', () => {
  it('stays short however often someone submits, and keeps what officers did', async () => {
    const { applicant, id } = await submitted(makeCycle());
    await moveTo(admin, id, 'coffeeChat');
    await db.insert(portalEvent).values(
      Array.from({ length: 3000 }, (_, index) => ({
        applicationId: id,
        actor: applicant.email,
        type: 'resubmit',
        createdAt: new Date(Date.now() + index),
      })),
    );
    const events = (await getApplication(admin, id))?.events ?? [];
    expect(events.length).toBeLessThan(30);
    const types = events.map(({ type }) => type);
    expect(types.slice(-2)).toEqual(['stage', 'submit']);
    const dates = events.map(({ createdAt }) => createdAt);
    expect(dates).toEqual([...dates].sort().reverse());
  });
});

describe('export', () => {
  it('gives the time in Pacific time, as a spreadsheet reads it', async () => {
    const cycle = makeCycle();
    const winter = await submitted(cycle, 'Winter');
    const summer = await submitted(cycle, 'Summer');
    for (const [{ id }, submittedAt] of [
      // Both are the day after in UTC.
      [winter, '2027-01-12T07:59:05Z'],
      [summer, '2027-07-02T06:30:00Z'],
    ] as const) {
      await db
        .update(portalApplication)
        .set({ submittedAt: new Date(submittedAt) })
        .where(eq(portalApplication.id, id));
    }
    const csv = await exportApplications(reviewer, cycle.id);
    expect(csv).toContain('"Submitted (Pacific)"');
    expect(csv).toContain('"2027-01-11 23:59:05"');
    expect(csv).toContain('"2027-07-01 23:30:00"');
  });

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

  it('names both stages in the club’s words', async () => {
    const cycle = makeCycle();
    const { id } = await submitted(cycle);
    await moveTo(admin, id, 'finalRound');
    const csv = () => exportApplications(reviewer, cycle.id);
    // The cycle is gone from Sanity.
    expect(await csv()).toContain('"Interview","Applied"');

    const { finalRound, applied } = cycle.stages;
    published.set(cycle.id, {
      ...cycle,
      stages: {
        ...cycle.stages,
        applied: { ...applied, label: 'Received' },
        finalRound: { ...finalRound, label: 'Panel' },
      },
    });
    const [header, row] = (await csv()).split('\r\n');
    expect(header).toContain(
      '"Stage (internal)","Stage (released to applicant)"',
    );
    expect(row).toContain('"Panel","Received"');
    expect(row).not.toContain('finalRound');
  });

  it('leaves out an average until the officer has scored too', async () => {
    const cycle = makeCycle();
    const { id } = await submitted(cycle);
    const review = { applicationId: id, round: 'application' } as const;
    await saveReview(admin, fromOnePage({ ...review, score: 2, notes: '' }));
    await saveReview(
      reviewer,
      fromOnePage({ ...review, score: null, notes: 'later' }),
    );
    const cells = async (viewer: Viewer) =>
      (await exportApplications(viewer, cycle.id)).split('\r\n')[1];
    expect(await cells(reviewer)).toContain('Hidden until you score');
    await saveReview(reviewer, fromOnePage({ ...review, score: 5, notes: '' }));
    expect(await cells(reviewer)).toContain('3.5');
    const other = await makeViewer(db, 'admin');
    expect(await cells(other)).toContain('3.5');
  });
});

describe('saving a review', () => {
  const page = () => {
    const id = randomUUID();
    let number = 0;
    return (basedOn: string | null) => ({
      basedOn,
      edit: { page: id, number: ++number },
    });
  };
  async function setup() {
    const { id } = await submitted(makeCycle());
    const target = { applicationId: id, round: 'coffeeChat' } as const;
    const stored = async () =>
      (await getApplication(admin, id))?.reviews.map(({ score, notes }) => ({
        score,
        notes,
      }));
    return { id, target, stored };
  }

  it('changes only what was sent, and says when', async () => {
    const { id, target, stored } = await setup();
    const laptop = page();
    const first = await saveReview(admin, {
      ...target,
      notes: 'warm',
      ...laptop(null),
    });
    if (!first.ok) throw new Error(first.reason);
    expect(first.review).toMatchObject({ score: null, notes: 'warm' });
    const read = (await getApplication(admin, id))?.reviews[0];
    expect(read?.updatedAt).toBe(first.review.updatedAt);

    await saveReview(admin, { ...target, score: 4, ...laptop(null) });
    expect(await stored()).toEqual([{ score: 4, notes: 'warm' }]);
    await saveReview(admin, { ...target, score: null, ...laptop(null) });
    expect(await stored()).toEqual([{ score: null, notes: 'warm' }]);
  });

  it('never overwrites what another device saved since', async () => {
    const { target, stored } = await setup();
    const laptop = page();
    const phone = page();
    await saveReview(admin, {
      ...target,
      notes: 'from the phone',
      ...phone(null),
    });
    const stale = await saveReview(admin, {
      ...target,
      score: 4,
      ...laptop(null),
    });
    expect(stale).toMatchObject({
      ok: false,
      reason: 'conflict',
      review: { score: null, notes: 'from the phone' },
    });
    expect(await stored()).toEqual([{ score: null, notes: 'from the phone' }]);

    if (stale.ok || stale.reason !== 'conflict') throw new Error('no conflict');
    await saveReview(admin, {
      ...target,
      score: 4,
      ...laptop(stale.review.updatedAt),
    });
    expect(await stored()).toEqual([{ score: 4, notes: 'from the phone' }]);
    // Now the phone is the one that is behind.
    expect(
      await saveReview(admin, { ...target, notes: 'more', ...phone(null) }),
    ).toMatchObject({ ok: false, reason: 'conflict' });
  });

  it('keeps the last words when one page\u2019s saves arrive out of order', async () => {
    const { target, stored } = await setup();
    const laptop = page();
    const older = { ...target, notes: 'first', ...laptop(null) };
    const newer = {
      ...target,
      score: 3,
      notes: 'first and last',
      ...laptop(null),
    };
    await saveReview(admin, newer);
    expect(await saveReview(admin, older)).toMatchObject({
      ok: true,
      review: { score: 3, notes: 'first and last' },
    });
    expect(await stored()).toEqual([{ score: 3, notes: 'first and last' }]);
  });

  it('lets only one of two first saves in', async () => {
    const { target } = await setup();
    const results = await Promise.all(
      [page(), page()].map((edit, index) =>
        saveReview(admin, { ...target, notes: `page ${index}`, ...edit(null) }),
      ),
    );
    expect(results.map(({ ok }) => ok).sort()).toEqual([false, true]);
  });
});
