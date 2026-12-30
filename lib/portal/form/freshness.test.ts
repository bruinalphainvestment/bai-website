/** Which of the portal's requests read the cycle from Sanity again. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST as postFile } from '@/app/api/portal/files/route';
import { POST as postLatest } from '@/app/apply/form/latest/route';
import { POST as postSave } from '@/app/apply/form/save/route';
import { POST as postSubmit } from '@/app/apply/form/submit/route';
import {
  releaseAction,
  resendAction,
  retryEmailAction,
} from '@/app/apply/review/actions';

import { getApplication } from '../data/applicants';
import { getOrCreateDraft } from '../data/applications';
import { setStage } from '../data/review';
import type { Db } from '../db';
import { makeCycle, makeViewer, PDF, useTestDb } from '../db/testing';
import type { Viewer } from '../types';

const { access, fetch } = vi.hoisted(() => ({
  access: { viewer: null as Viewer | null },
  fetch: vi.fn(),
}));

vi.mock('@/sanity/lib/client', () => ({
  client: { withConfig: () => ({ fetch }) },
}));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('../files/store', async () => ({
  getStore: (await import('../db/testing')).memoryStore,
}));
vi.mock('../access', async (original) => ({
  ...(await original<typeof import('../access')>()),
  viewerFromHeaders: async () => access.viewer,
  checkViewer: async () => ({ viewer: access.viewer }),
  requireAdmin: async () => access.viewer,
}));

const ORIGIN = 'http://apply.localhost:3000';

let db: Db;
let documents = 0;
let subject: string;
let cycleId: string;
beforeEach(async () => {
  db = await useTestDb();
  // A new id each time, because the shared reads outlive a test.
  cycleId = `freshness-${++documents}`;
  subject = 'Old words';
  const { opensAt, closesAt } = makeCycle();
  const read = () => ({
    _id: cycleId,
    opensAt,
    closesAt,
    sections: [
      {
        _key: 'all',
        questions: [
          { _key: 'why', type: 'shortText', label: 'Why?' },
          { _key: 'resume', type: 'file', label: 'Resume' },
        ],
      },
    ],
    emails: { update: { subject, body: 'Hi' } },
  });
  // The cached portal page still has the words from when it was read.
  const cached = read();
  fetch.mockReset();
  fetch.mockImplementation(async (_query, params, options) => {
    const isFresh = options.cache === 'no-store';
    if ('id' in params) return isFresh ? read() : cached;
    return { currentCycle: cached };
  });
});

const freshReads = () =>
  fetch.mock.calls.filter(([, , options]) => options.cache === 'no-store')
    .length;

function post(path: string, body: object | FormData) {
  const isForm = body instanceof FormData;
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, host: 'apply.localhost:3000' },
    body: isForm ? body : JSON.stringify(body),
  });
}

async function apply(viewer: Viewer) {
  access.viewer = viewer;
  const draft = await getOrCreateDraft(viewer, makeCycle({ id: cycleId }));
  const account = viewer.userId;
  const latest = await postLatest(post('/form/latest', { account }));
  const { formId } = (await latest.json()) as { formId: string };
  const write = (version: number, why: string) => ({
    account,
    formId,
    application: draft?.id,
    version,
    answers: { why },
  });
  return { id: draft?.id ?? '', account, write };
}

describe('the form', () => {
  it('shares one fresh read between opening, saving, uploading and submitting', async () => {
    const { account, write } = await apply(await makeViewer(db));
    const saved = await postSave(post('/form/save', write(0, 'a')));
    expect(await saved.json()).toMatchObject({ ok: true, version: 1 });

    const form = new FormData();
    form.set('account', account);
    form.set('cycleId', cycleId);
    form.set('questionKey', 'resume');
    form.set('file', new File([new Uint8Array(PDF)], 'resume.pdf'));
    expect((await postFile(post('/api/portal/files', form))).status).toBe(201);

    const sent = await postSubmit(post('/form/submit', write(1, 'a')));
    expect(await sent.json()).toMatchObject({ ok: true });
    expect(freshReads()).toBe(1);
  });

  it('reads nothing for an upload to a made-up cycle', async () => {
    const { account } = await apply(await makeViewer(db));
    const before = freshReads();
    for (const id of ['made-up-1', 'made-up-2']) {
      const form = new FormData();
      form.set('account', account);
      form.set('cycleId', id);
      form.set('questionKey', 'resume');
      form.set('file', new File([new Uint8Array(PDF)], 'resume.pdf'));
      const response = await postFile(post('/api/portal/files', form));
      expect(response.status).toBe(404);
    }
    expect(freshReads()).toBe(before);
  });
});

describe('emails', () => {
  it('have the words of this moment when released, resent or retried', async () => {
    const { id, write } = await apply(await makeViewer(db));
    await postSubmit(post('/form/submit', write(0, 'a')));
    const admin = await makeViewer(db, 'admin');
    await setStage(
      admin,
      { applicationId: id, stage: 'applied' },
      'coffeeChat',
    );
    access.viewer = admin;

    const subjects: string[] = [];
    let status = 403;
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'account');
    vi.stubEnv('CLOUDFLARE_EMAIL_TOKEN', 'token');
    vi.stubEnv('PORTAL_EMAIL_FROM', 'portal@example.com');
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      subjects.push(JSON.parse(String(init.body)).subject);
      return Response.json(
        { success: false, errors: [{ code: 1 }], result: null },
        { status },
      );
    });

    subject = 'Words for the release';
    await releaseAction({
      account: admin.userId,
      applications: [{ applicationId: id, stage: 'coffeeChat' }],
    });
    expect(subjects).toEqual([subject]);

    subject = 'Words for the resend';
    status = 400;
    await resendAction({ account: admin.userId });
    expect(subjects).toContain(subject);

    subject = 'Words for the retry';
    const emailId =
      (await getApplication(admin, id))?.updateEmail?.id ?? 'missing';
    await retryEmailAction({
      account: admin.userId,
      applicationId: id,
      emailId,
    });
    expect(subjects.at(-1)).toBe(subject);

    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});
