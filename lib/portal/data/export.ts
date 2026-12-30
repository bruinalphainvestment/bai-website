import 'server-only';

import { and, eq } from 'drizzle-orm';

import { getDb } from '../db';
import { portalApplication } from '../db/schema';
import { portalUrl } from '../env';
import { stageLabels } from '../form/defaults';
import { loadCycle } from '../form/load';
import { toPacific } from '../format';
import { ROUND_LABELS } from '../stages';
import {
  REVIEW_ROUNDS,
  type AnswerValue,
  type Question,
  type Viewer,
} from '../types';
import { listApplications, reviewable } from './applicants';
import { toCsv } from './csv';
import { recordEvent } from './shared';

function answerText(
  question: Question | undefined,
  value: AnswerValue | undefined,
): string {
  if (value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join('; ');
  return question?.type === 'file'
    ? `${portalUrl()}/api/portal/files/${value}`
    : value;
}

/**
 * Every submitted application of one cycle but the officer's own, one row each,
 * as CSV. Columns are the questions people were asked, so ones since deleted in
 * Sanity still show. Like the pages, it leaves out an average the officer hasn't
 * scored toward yet; an admin gets them all.
 */
export async function exportApplications(
  viewer: Viewer,
  cycleId: string,
): Promise<string> {
  // Checks the role before anything is read.
  const items = await listApplications(viewer, cycleId);
  const stages = stageLabels(await loadCycle(cycleId));
  const db = await getDb();
  const rows = await db
    .select({
      id: portalApplication.id,
      answers: portalApplication.submittedAnswers,
      form: portalApplication.submittedForm,
    })
    .from(portalApplication)
    .where(and(reviewable(viewer), eq(portalApplication.cycleId, cycleId)));

  const byId = new Map(
    rows.map(({ id, answers, form }) => [
      id,
      {
        answers: answers ?? {},
        questions: new Map(
          (form ?? [])
            .flatMap((section) => section.questions)
            .map((question) => [question.key, question]),
        ),
      },
    ]),
  );
  // Newest submission first, so its wording is the one that names the column.
  const labels = new Map<string, string>();
  for (const { id } of items) {
    for (const [key, { label }] of byId.get(id)?.questions ?? []) {
      if (!labels.has(key)) labels.set(key, label);
    }
  }

  await db.transaction((tx) =>
    recordEvent(tx, {
      actor: viewer.email,
      type: 'export',
      data: { cycleId, applications: items.length },
    }),
  );

  return toCsv([
    [
      'Name',
      'Email',
      'Submitted (Pacific)',
      'Stage (internal)',
      'Stage (released to applicant)',
      ...REVIEW_ROUNDS.map((round) => `${ROUND_LABELS[round]} average`),
      ...labels.values(),
    ],
    ...items.map((item) => {
      const application = byId.get(item.id);
      return [
        item.name,
        item.email,
        toPacific(new Date(item.submittedAt)),
        stages[item.stage],
        item.releasedStage && stages[item.releasedStage],
        ...REVIEW_ROUNDS.map((round) => {
          const { average, myScore } = item.rounds[round];
          if (average === null) return null;
          return myScore === null && viewer.officer !== 'admin'
            ? 'Hidden until you score'
            : Math.round(average * 100) / 100;
        }),
        ...[...labels.keys()].map((key) =>
          answerText(
            application?.questions.get(key),
            application?.answers[key],
          ),
        ),
      ];
    }),
  ]);
}
