import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { GET as exportCsv } from '@/app/api/portal/export/route';
import { GET as getFile } from '@/app/api/portal/files/[id]/route';
import { POST as postFile } from '@/app/api/portal/files/route';

import { getAuth } from './auth';
import { getMine, saveDraft, submit } from './data/applications';
import { MAX_FILES_PER_USER } from './data/files';
import { MAX_DOWNLOADS_PER_DAY, MAX_UPLOADS_PER_MONTH } from './data/usage';
import type { Db } from './db';
import {
  portalFile,
  portalOfficer,
  portalTransfer,
  session,
} from './db/schema';
import {
  closed,
  DOCX,
  makeCycle,
  PDF,
  storedPathnames,
  useTestDb,
} from './db/testing';
import { viewerFromHeaders } from './access';
import type { Cycle, OfficerRole } from './types';
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from './types';

vi.mock('./files/store', async () => ({
  getStore: (await import('./db/testing')).memoryStore,
}));

const cycles = new Map<string, Cycle>();
/** The one that was made last. */
let currentId = '';
vi.mock('./form/load', () => ({
  loadCycle: async (id: string) => cycles.get(id) ?? null,
  loadPortal: async () => ({
    landing: { contactEmail: 'club@example.com' },
    cycle: cycles.get(currentId) ?? null,
  }),
}));

const HOST = 'apply.localhost:3000';
const ORIGIN = `http://${HOST}`;

let db: Db;
beforeAll(async () => {
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('PORTAL_URL', ORIGIN);
  vi.stubEnv('PORTAL_TEST_AUTH', '1');
  db = await useTestDb();
});

function newCycle(): Cycle {
  const cycle = makeCycle();
  cycles.set(cycle.id, cycle);
  currentId = cycle.id;
  return cycle;
}

let people = 0;
/** Signs someone up over HTTP and returns their cookie. */
async function signUp(officer?: OfficerRole) {
  const email = `person-${++people}@example.com`;
  if (officer) {
    await db
      .insert(portalOfficer)
      .values({ email, role: officer, addedBy: 'setup' });
  }
  const auth = await getAuth();
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        'User-Agent': 'A browser',
        'X-Forwarded-For': '203.0.113.7',
      },
      body: JSON.stringify({ name: 'Test', email, password: 'long password' }),
    }),
  );
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  const viewer = await viewerFromHeaders(new Headers({ cookie }));
  if (!viewer) throw new Error('not signed in');
  return { cookie, viewer };
}

type Upload = {
  /** Who the page is for. Whoever is signed in, unless a test says otherwise. */
  account?: string;
  cookie?: string;
  cycleId: string;
  questionKey?: string;
  name?: string;
  type?: string;
  bytes?: Buffer;
  origin?: string;
};

async function upload(input: Upload) {
  const { cookie = '', origin = ORIGIN, bytes = PDF } = input;
  const viewer = await viewerFromHeaders(new Headers({ cookie }));
  const form = new FormData();
  form.set('account', input.account ?? viewer?.userId ?? '');
  form.set('cycleId', input.cycleId);
  form.set('questionKey', input.questionKey ?? 'resume');
  form.set(
    'file',
    new File([new Uint8Array(bytes)], input.name ?? 'resume.pdf', {
      type: input.type ?? 'application/pdf',
    }),
  );
  return postFile(
    new Request(`${ORIGIN}/api/portal/files`, {
      method: 'POST',
      headers: { cookie, origin, host: HOST },
      body: form,
    }),
  );
}

async function uploadedId(input: Upload): Promise<string> {
  const response = await upload(input);
  expect(response.status).toBe(201);
  return ((await response.json()) as { file: { id: string } }).file.id;
}

function read(id: string, cookie = '', etag?: string | null) {
  return getFile(
    new Request(`${ORIGIN}/api/portal/files/${id}`, {
      headers: { cookie, ...(etag ? { 'if-none-match': etag } : {}) },
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe('signing in', () => {
  it('keeps no address or browser of the person', async () => {
    const { viewer } = await signUp();
    const rows = await db
      .select({ ip: session.ipAddress, browser: session.userAgent })
      .from(session)
      .where(eq(session.userId, viewer.userId));
    expect(rows).toEqual([{ ip: null, browser: null }]);
  });
});

describe('uploading', () => {
  it('refuses a page that belongs to someone who has since signed out', async () => {
    const { id: cycleId } = newCycle();
    const before = await signUp();
    const now = await signUp();
    const response = await upload({
      cycleId,
      cookie: now.cookie,
      account: before.viewer.userId,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'account' });
    expect(await getMine(now.viewer, cycleId)).toBeNull();
  });

  it('needs a session and the same origin', async () => {
    const { id: cycleId } = newCycle();
    expect((await upload({ cycleId })).status).toBe(401);
    const { cookie } = await signUp();
    const origin = 'https://www.bruinalphainvestment.com';
    expect((await upload({ cycleId, cookie, origin })).status).toBe(403);
  });

  it.each<[string, Partial<Upload>, number]>([
    ['HTML called PDF', { bytes: Buffer.from('<script>1</script>') }, 415],
    ['a PDF called docx', { name: 'resume.docx' }, 415],
    ['a PDF called html', { name: 'resume.pdf.html' }, 415],
    [
      'a zip called docx',
      { name: 'a.docx', bytes: Buffer.from('PK\x03\x04') },
      415,
    ],
    [
      'a docx with macros',
      {
        name: 'a.docx',
        bytes: Buffer.concat([DOCX, Buffer.from('vbaProject.bin')]),
      },
      415,
    ],
    ['an empty file', { bytes: Buffer.alloc(0) }, 415],
    [
      'a file over the limit',
      { bytes: Buffer.concat([PDF, Buffer.alloc(MAX_UPLOAD_BYTES)]) },
      413,
    ],
    ['a question without files', { questionKey: 'why' }, 400],
    ['an unknown question', { questionKey: 'nope' }, 400],
    ['an unknown cycle', { cycleId: 'nope' }, 404],
  ])('refuses %s', async (_, input, status) => {
    const { cookie } = await signUp();
    const response = await upload({ cycleId: newCycle().id, cookie, ...input });
    expect(response.status).toBe(status);
  });

  it('refuses a body with no length once it passes the limit', async () => {
    const { cookie } = await signUp();
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1024 * 1024;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    const response = await postFile(
      new Request(`${ORIGIN}/api/portal/files`, {
        method: 'POST',
        headers: {
          cookie,
          origin: ORIGIN,
          host: HOST,
          'Content-Type': 'multipart/form-data; boundary=x',
        },
        body,
        duplex: 'half',
      } as RequestInit),
    );
    expect(response.status).toBe(413);
    expect(sent).toBeLessThan(MAX_UPLOAD_BYTES * 2);
  });

  it.each(['word/document.xml', 'word/document2.xml'])(
    'takes a docx whose main part is %s',
    async (part) => {
      const bytes = Buffer.from(
        DOCX.toString('latin1').replace('word/document.xml', part),
        'latin1',
      );
      const { cookie } = await signUp();
      const input = { cycleId: newCycle().id, cookie, name: 'a.docx', bytes };
      expect((await upload(input)).status).toBe(201);
    },
  );

  it('is closed when the cycle is', async () => {
    const cycle = newCycle();
    cycles.set(cycle.id, closed(cycle));
    const { cookie } = await signUp();
    expect((await upload({ cycleId: cycle.id, cookie })).status).toBe(403);
  });

  it('ignores the type the browser claims', async () => {
    const { id: cycleId } = newCycle();
    const { cookie } = await signUp();
    const id = await uploadedId({ cycleId, cookie, type: 'text/html' });
    const response = await read(id, cookie);
    expect(response.headers.get('content-type')).toBe(UPLOAD_TYPES.pdf);
  });

  it('removes earlier uploads nobody uses and keeps the submitted one', async () => {
    const cycle = newCycle();
    const { cookie, viewer } = await signUp();
    const input = { cycleId: cycle.id, cookie };
    const first = await uploadedId(input);
    const stored = storedPathnames().length;
    const kept = await uploadedId(input);
    expect(storedPathnames()).toHaveLength(stored);
    expect((await read(first, cookie)).status).toBe(404);

    await submit(viewer, cycle, {
      answers: { why: 'x', resume: kept },
      version: 0,
    });
    const draft = await uploadedId(input);
    await saveDraft(viewer, cycle, {
      answers: { why: 'x', resume: draft },
      version: 1,
    });
    const latest = await uploadedId(input);
    for (const id of [kept, draft, latest]) {
      expect((await read(id, cookie)).status).toBe(200);
    }
  });

  it('has a limit per person', async () => {
    const cycle = newCycle();
    const { cookie, viewer } = await signUp();
    await uploadedId({ cycleId: cycle.id, cookie });
    const application = await getMine(viewer, cycle.id);
    await db.insert(portalFile).values(
      Array.from({ length: MAX_FILES_PER_USER - 1 }, (_, index) => ({
        ownerUserId: viewer.userId,
        applicationId: application?.id ?? '',
        questionKey: `old-${index}`,
        pathname: `${viewer.userId}-${index}`,
        filename: 'a.pdf',
        contentType: UPLOAD_TYPES.pdf,
        size: 1,
      })),
    );
    const response = await upload({
      cycleId: cycle.id,
      cookie,
      questionKey: 'sample',
    });
    expect(response.status).toBe(409);
  });

  it('says whom to email when nobody can upload', async () => {
    const { id: cycleId } = newCycle();
    const { cookie } = await signUp();
    await db.insert(portalTransfer).values(
      Array.from({ length: MAX_UPLOADS_PER_MONTH }, () => ({
        kind: 'upload' as const,
        size: 1,
      })),
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await upload({ cycleId, cookie });
    logged.mockRestore();
    await db.delete(portalTransfer);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: expect.stringContaining('club@example.com'),
    });
  });
});

describe('reading a file', () => {
  it('doesn’t read a file again that its owner’s browser has kept', async () => {
    const cycle = newCycle();
    const { cookie, viewer } = await signUp();
    const id = await uploadedId({ cycleId: cycle.id, cookie });
    const first = await read(id, cookie);
    const etag = first.headers.get('etag');
    const reads = () =>
      db
        .select()
        .from(portalTransfer)
        .where(eq(portalTransfer.kind, 'download'));
    const before = await reads();

    for (const sent of [etag, `W/${etag}`]) {
      const again = await read(id, cookie, sent);
      expect(again.status).toBe(304);
      expect(await again.text()).toBe('');
      expect(again.headers.get('cache-control')).toBe('private, no-cache');
    }
    expect(await reads()).toHaveLength(before.length);

    // Having a copy opens nothing for anyone else.
    const other = await signUp();
    expect((await read(id, other.cookie, etag)).status).toBe(404);
    expect((await read(id, '', etag)).status).toBe(401);
    // And another version is another file.
    expect((await read(id, cookie, '"other"')).status).toBe(200);

    await submit(viewer, cycle, {
      answers: { why: 'x', resume: id },
      version: 0,
    });
    const officer = await signUp('reviewer');
    const theirs = await read(id, officer.cookie);
    expect(theirs.headers.get('cache-control')).toBe('private, no-store');
  });

  it('answers with a page once someone has opened too many', async () => {
    const { id: cycleId } = newCycle();
    const { cookie, viewer } = await signUp();
    const id = await uploadedId({ cycleId, cookie });
    await db.insert(portalTransfer).values(
      Array.from({ length: MAX_DOWNLOADS_PER_DAY.applicant }, () => ({
        kind: 'download' as const,
        size: 1,
        userId: viewer.userId,
      })),
    );
    const response = await read(id, cookie);
    expect(response.status).toBe(429);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const page = await response.text();
    expect(page).toContain('Try again tomorrow');
    expect(page).toContain('club@example.com');
  });

  it('serves a PDF inline to its owner, who has to ask each time', async () => {
    const { id: cycleId } = newCycle();
    const { cookie } = await signUp();
    const name = '../../Ré"su\r\nmé.pdf';
    const id = await uploadedId({ cycleId, cookie, name });
    const response = await read(id, cookie);
    expect(Buffer.from(await response.arrayBuffer()).equals(PDF)).toBe(true);
    const disposition = response.headers.get('content-disposition') ?? '';
    expect(disposition).toMatch(
      /^inline; filename="[^"\r\n/]*\.pdf"; filename\*=UTF-8''/,
    );
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('serves a Word file only as a sandboxed download', async () => {
    const { id: cycleId } = newCycle();
    const { cookie } = await signUp();
    const id = await uploadedId({
      cycleId,
      cookie,
      name: 'a.DOCX',
      bytes: DOCX,
    });
    const response = await read(id, cookie);
    expect(response.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(response.headers.get('content-security-policy')).toContain(
      'sandbox',
    );
  });

  it('is a 404 for other applicants, and for officers until it is submitted', async () => {
    const cycle = newCycle();
    const { cookie, viewer } = await signUp();
    const other = await signUp();
    const officer = await signUp('reviewer');
    const id = await uploadedId({ cycleId: cycle.id, cookie });

    expect((await read(id)).status).toBe(401);
    expect((await read(id, other.cookie)).status).toBe(404);
    expect((await read('nonsense', cookie)).status).toBe(404);
    expect((await read(id, officer.cookie)).status).toBe(404);
    await submit(viewer, cycle, {
      answers: { why: 'x', resume: id },
      version: 0,
    });
    expect((await read(id, officer.cookie)).status).toBe(200);
    expect((await read(id, other.cookie)).status).toBe(404);
  });
});

describe('exporting', () => {
  it('is for officers', async () => {
    const cycle = newCycle();
    const get = (cookie: string, query = `?cycle=${cycle.id}`) =>
      exportCsv(
        new Request(`${ORIGIN}/api/portal/export${query}`, {
          headers: { cookie },
        }),
      );
    expect((await get('')).status).toBe(401);
    expect((await get((await signUp()).cookie)).status).toBe(404);
    const { cookie } = await signUp('reviewer');
    expect((await get(cookie, '')).status).toBe(400);
    const response = await get(cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('cache-control')).toBe('private, no-store');

    // Evening in Los Angeles, and already the next day in UTC.
    vi.useFakeTimers({
      now: new Date('2027-01-12T04:00:00Z'),
      toFake: ['Date'],
    });
    const evening = await exportCsv(
      new Request(`${ORIGIN}/api/portal/export?cycle=${cycle.id}`, {
        headers: { cookie: (await signUp('reviewer')).cookie },
      }),
    ).finally(() => vi.useRealTimers());
    expect(evening.headers.get('content-disposition')).toContain(
      'applications-2027-01-11.csv',
    );
  });
});
