import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { Db } from '../db';
import { portalApplication, portalEmail, portalEvent } from '../db/schema';
import {
  closed,
  fromOnePage,
  makeCycle,
  makeViewer,
  PDF,
  useTestDb,
} from '../db/testing';
import { hasUnsubmittedChanges } from '../form/progress';
import type { Cycle, Viewer } from '../types';
import {
  getMine,
  getOrCreateDraft,
  saveDraft,
  submit,
  type MyApplication,
} from './applications';
import { getReadableFile, uploadFile } from './files';
import { saveReview, setStage } from './review';

vi.mock('../files/store', async () => ({
  getStore: (await import('../db/testing')).memoryStore,
}));

let db: Db;
beforeAll(async () => {
  db = await useTestDb();
});

async function start(cycle: Cycle, viewer?: Viewer) {
  const applicant = viewer ?? (await makeViewer(db));
  const draft = await getOrCreateDraft(applicant, cycle);
  if (!draft) throw new Error('no draft');
  return { applicant, draft };
}

async function upload(viewer: Viewer, cycle: Cycle, questionKey = 'resume') {
  const result = await uploadFile(viewer, cycle, {
    questionKey,
    filename: 'resume.pdf',
    bytes: PDF,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.file;
}

/** As the applicant's pages ask it. */
function hasChanges(cycle: Cycle, mine: MyApplication): boolean {
  return hasUnsubmittedChanges(
    cycle.sections,
    mine.answers,
    mine.submittedAnswers,
  );
}

describe('drafts', () => {
  it('starts one application per person and cycle', async () => {
    const cycle = makeCycle();
    const { applicant, draft } = await start(cycle);
    const again = await getOrCreateDraft(applicant, cycle);
    expect(again?.id).toBe(draft.id);
    expect(draft).toMatchObject({ answers: {}, version: 0, submittedAt: null });
  });

  it('saves and counts versions', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    const saved = await saveDraft(applicant, cycle, {
      answers: { why: 'because', unknown: 'x' },
      version: 0,
    });
    expect(saved).toMatchObject({ ok: true, version: 1, errors: {} });
    expect((await getMine(applicant, cycle.id))?.answers).toEqual({
      why: 'because',
    });
  });

  it('lets one of two concurrent saves win and tells the other', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    const results = await Promise.all(
      ['one', 'two'].map((why) =>
        saveDraft(applicant, cycle, { answers: { why }, version: 0 }),
      ),
    );
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    const lost = results.find(({ ok }) => !ok);
    expect(lost).toMatchObject({
      reason: 'conflict',
      application: { version: 1 },
    });
  });

  it('accepts a retry of a save that already worked', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    const input = { answers: { why: 'same' }, version: 0 };
    await saveDraft(applicant, cycle, input);
    expect(await saveDraft(applicant, cycle, input)).toMatchObject({
      ok: true,
      version: 1,
    });
  });

  it('refuses everything outside the open window', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    const input = { answers: { why: 'late' }, version: 0 };
    const upcoming = { ...cycle, opensAt: null };
    for (const shut of [closed(cycle), upcoming]) {
      const refused = { ok: false, reason: 'closed' };
      expect(await saveDraft(applicant, shut, input)).toEqual(refused);
      expect(await submit(applicant, shut, input)).toEqual(refused);
      expect(
        await uploadFile(applicant, shut, {
          questionKey: 'resume',
          filename: 'a.pdf',
          bytes: PDF,
        }),
      ).toEqual(refused);
      expect(await getOrCreateDraft(await makeViewer(db), shut)).toBeNull();
    }
    expect((await getMine(applicant, cycle.id))?.answers).toEqual({});
  });
});

describe('another applicant', () => {
  it('cannot read, save over, submit or use the files of someone else', async () => {
    const cycle = makeCycle();
    const { applicant: owner } = await start(cycle);
    const file = await upload(owner, cycle);
    await saveDraft(owner, cycle, {
      answers: { why: 'mine', resume: file.id },
      version: 0,
    });

    const other = await makeViewer(db);
    const input = { answers: { why: 'stolen' }, version: 1 };
    expect(await getMine(other, cycle.id)).toBeNull();
    const missing = { ok: false, reason: 'missing' };
    expect(await saveDraft(other, cycle, input)).toEqual(missing);
    expect(await submit(other, cycle, input)).toEqual(missing);
    expect(await getReadableFile(other, file.id)).toBeNull();

    await getOrCreateDraft(other, cycle);
    const withTheirFile = {
      answers: { why: 'hi', resume: file.id },
      version: 0,
    };
    expect(await submit(other, cycle, withTheirFile)).toMatchObject({
      reason: 'invalid',
      errors: { resume: expect.any(String) },
    });
    expect(await saveDraft(other, cycle, withTheirFile)).toMatchObject({
      ok: true,
      errors: { resume: expect.any(String) },
    });
    expect((await getMine(other, cycle.id))?.answers).toEqual({ why: 'hi' });
    expect((await getMine(owner, cycle.id))?.answers.why).toBe('mine');
  });

  it('cannot use a file from another question or another cycle', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    const file = await upload(applicant, cycle, 'sample');
    const wrongQuestion = await saveDraft(applicant, cycle, {
      answers: { resume: file.id },
      version: 0,
    });
    expect(wrongQuestion).toMatchObject({
      errors: { resume: expect.any(String) },
    });

    const nextCycle = makeCycle();
    await start(nextCycle, applicant);
    const wrongCycle = await saveDraft(applicant, nextCycle, {
      answers: { sample: file.id },
      version: 0,
    });
    expect(wrongCycle).toMatchObject({
      errors: { sample: expect.any(String) },
    });
  });

  it.each(['not-a-uuid', '', "' or 1=1"])(
    'treats id %j as missing',
    async (id) => {
      const cycle = makeCycle();
      const { applicant } = await start(cycle);
      expect(await getReadableFile(applicant, id)).toBeNull();
      expect(
        await saveDraft(applicant, cycle, {
          answers: { resume: id },
          version: 0,
        }),
      ).toMatchObject({ ok: true });
    },
  );
});

describe('submitting', () => {
  it('needs the required answers', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    expect(
      await submit(applicant, cycle, { answers: { why: ' ' }, version: 0 }),
    ).toMatchObject({ reason: 'invalid', errors: { why: expect.any(String) } });
  });

  it('keeps the form as it was and records one event and one email for a double click', async () => {
    const cycle = makeCycle();
    const { applicant, draft } = await start(cycle);
    const input = { answers: { why: 'yes' }, version: 0 };
    const results = await Promise.all([
      submit(applicant, cycle, input),
      submit(applicant, cycle, input),
    ]);
    for (const result of results) {
      expect(result).toMatchObject({
        ok: true,
        application: {
          version: 1,
          submittedAnswers: { why: 'yes' },
          submittedForm: cycle.sections,
          releasedStage: 'applied',
        },
      });
      expect(result.ok && hasChanges(cycle, result.application)).toBe(false);
    }
    const events = await db
      .select()
      .from(portalEvent)
      .where(eq(portalEvent.applicationId, draft.id));
    expect(events.map(({ type }) => type)).toEqual(['submit']);
    const emails = await db
      .select()
      .from(portalEmail)
      .where(eq(portalEmail.applicationId, draft.id));
    // No mail service is configured here.
    expect(emails).toMatchObject([{ kind: 'received', status: 'skipped' }]);
  });

  it('allows edits and a second submission until the close date', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    await submit(applicant, cycle, { answers: { why: 'v1' }, version: 0 });
    await saveDraft(applicant, cycle, { answers: { why: 'v2' }, version: 1 });
    const mine = await getMine(applicant, cycle.id);
    expect(mine).toMatchObject({
      answers: { why: 'v2' },
      submittedAnswers: { why: 'v1' },
    });
    expect(mine && hasChanges(cycle, mine)).toBe(true);
    const again = { answers: { why: 'v2' }, version: 2 };
    expect(await submit(applicant, cycle, again)).toMatchObject({
      ok: true,
      application: { submittedAnswers: { why: 'v2' }, version: 3 },
    });
    expect(await submit(applicant, closed(cycle), again)).toEqual({
      ok: false,
      reason: 'closed',
    });
  });

  it('writes nothing when officers already have these answers and this form', async () => {
    const cycle = makeCycle();
    const { applicant, draft } = await start(cycle);
    const stored = async () => ({
      rows: await db
        .select()
        .from(portalApplication)
        .where(eq(portalApplication.id, draft.id)),
      events: await db
        .select()
        .from(portalEvent)
        .where(eq(portalEvent.applicationId, draft.id)),
    });
    await submit(applicant, cycle, { answers: { why: 'v1' }, version: 0 });
    const before = await stored();
    const again = { answers: { why: 'v1', sample: '' }, version: 1 };
    for (let times = 0; times < 3; times++) {
      const result = await submit(applicant, cycle, again);
      expect(result).toMatchObject({ ok: true, application: { version: 1 } });
      expect(result.ok && hasChanges(cycle, result.application)).toBe(false);
    }
    expect(await stored()).toEqual(before);

    // Going back to what was submitted changes the draft and nothing else.
    await saveDraft(applicant, cycle, { answers: { why: 'v2' }, version: 1 });
    const back = await submit(applicant, cycle, {
      answers: { why: 'v1' },
      version: 2,
    });
    expect(back).toMatchObject({
      ok: true,
      application: {
        version: 3,
        answers: { why: 'v1' },
        submittedAt: before.rows[0]?.submittedAt?.toISOString(),
      },
    });
    expect(back.ok && hasChanges(cycle, back.application)).toBe(false);
    expect((await stored()).events).toEqual(before.events);
  });

  it('writes nothing for a repeat with an optional box left unticked', async () => {
    const [section] = makeCycle().sections;
    const [why] = section?.questions ?? [];
    if (!section || !why) throw new Error('no question');
    const box = {
      ...why,
      key: 'box',
      type: 'confirm' as const,
      required: false,
    };
    const cycle = makeCycle({
      sections: [{ ...section, questions: [why, box] }],
    });
    const { applicant } = await start(cycle);
    const answers = { why: 'v1', box: false };
    await submit(applicant, cycle, { answers, version: 0 });
    expect(
      await submit(applicant, cycle, { answers, version: 1 }),
    ).toMatchObject({ ok: true, application: { version: 1 } });
  });

  it('writes nothing when only what officers see beside a name changed', async () => {
    const cycle = makeCycle();
    const marked = {
      ...cycle,
      sections: cycle.sections.map((section) => ({
        ...section,
        questions: section.questions.map((question) => ({
          ...question,
          showInList: true as const,
        })),
      })),
    };
    const { applicant, draft } = await start(cycle);
    const answers = { why: 'v1' };
    await submit(applicant, cycle, { answers, version: 0 });
    expect(
      await submit(applicant, marked, { answers, version: 1 }),
    ).toMatchObject({ ok: true, application: { version: 1 } });
    const events = await db
      .select({ type: portalEvent.type })
      .from(portalEvent)
      .where(eq(portalEvent.applicationId, draft.id));
    expect(events).toEqual([{ type: 'submit' }]);
  });

  it('counts as new with another form, or for someone whose address changed', async () => {
    const cycle = makeCycle();
    const { applicant, draft } = await start(cycle);
    const answers = { why: 'v1' };
    await submit(applicant, cycle, { answers, version: 0 });
    const [section] = cycle.sections;
    if (!section) throw new Error('no section');
    const reworded = {
      ...cycle,
      sections: [{ ...section, title: 'New title' }],
    };
    expect(
      await submit(applicant, reworded, { answers, version: 1 }),
    ).toMatchObject({
      application: { version: 2, submittedForm: reworded.sections },
    });
    const moved = { ...applicant, email: `new-${applicant.email}` };
    expect(
      await submit(moved, reworded, { answers, version: 2 }),
    ).toMatchObject({ application: { version: 3 } });
    const [row] = await db
      .select({ email: portalApplication.applicantEmail })
      .from(portalApplication)
      .where(eq(portalApplication.id, draft.id));
    expect(row?.email).toBe(moved.email);
  });

  it('does not count empty fields in the draft as changes', async () => {
    const cycle = makeCycle();
    const { applicant } = await start(cycle);
    await submit(applicant, cycle, { answers: { why: 'v1' }, version: 0 });
    await saveDraft(applicant, cycle, {
      answers: { why: 'v1', resume: '' },
      version: 1,
    });
    const mine = await getMine(applicant, cycle.id);
    expect(mine && hasChanges(cycle, mine)).toBe(false);
  });
});

describe('what an applicant can see', () => {
  it('never changes or leaks anything when officers move or score them', async () => {
    const cycle = makeCycle();
    const { applicant, draft } = await start(cycle);
    await submit(applicant, cycle, { answers: { why: 'yes' }, version: 0 });
    const before = await getMine(applicant, cycle.id);

    const reviewer = await makeViewer(db, 'reviewer', 'Secret Reviewer');
    expect(
      await setStage(
        reviewer,
        { applicationId: draft.id, stage: 'applied' },
        'rejected',
      ),
    ).toEqual({
      ok: true,
    });
    expect(
      await saveReview(
        reviewer,
        fromOnePage({
          applicationId: draft.id,
          round: 'application',
          score: 1,
          notes: 'private note',
        }),
      ),
    ).toMatchObject({ ok: true });
    const [row] = await db
      .select({ stage: portalApplication.stage })
      .from(portalApplication)
      .where(eq(portalApplication.id, draft.id));
    expect(row?.stage).toBe('rejected');

    const after = await getMine(applicant, cycle.id);
    expect(after).toEqual(before);
    const sent = JSON.stringify(after);
    for (const secret of [
      'rejected',
      '"stage"',
      'private note',
      'Secret',
      'updatedAt',
    ]) {
      expect(sent).not.toContain(secret);
    }
  });
});
