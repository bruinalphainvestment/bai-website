import 'server-only';

import { and, eq, isNotNull } from 'drizzle-orm';

import { getDb } from '../db';
import { portalApplication } from '../db/schema';
import { portalUrl } from '../env';
import {
  REVIEW_ROUNDS,
  type AnswerValue,
  type Question,
  type ReviewRound,
  type Viewer,
} from '../types';
import { toCsv } from './csv';
import { listApplications } from './review';
import { recordEvent } from './shared';

const ROUND_LABELS: Record<ReviewRound, string> = {
  application: 'Application average',
  coffeeChat: 'Coffee chat average',
  finalRound: 'Final round average',
};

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
 * Every submitted application of one cycle, one row each, as CSV. Columns are
 * the questions people were asked, so ones since deleted in Sanity still show.
 */
export async function exportApplications(
  viewer: Viewer,
  cycleId: string,
): Promise<string> {
  // Checks the role before anything is read.
  const items = await listApplications(viewer, cycleId);
  const db = await getDb();
  const rows = await db
    .select({
      id: portalApplication.id,
      answers: portalApplication.submittedAnswers,
      form: portalApplication.submittedForm,
    })
    .from(portalApplication)
    .where(
      and(
        eq(portalApplication.cycleId, cycleId),
        isNotNull(portalApplication.submittedAt),
      ),
    );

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
      'Submitted',
      'Stage',
      'Released stage',
      ...REVIEW_ROUNDS.map((round) => ROUND_LABELS[round]),
      ...labels.values(),
    ],
    ...items.map((item) => {
      const application = byId.get(item.id);
      return [
        item.name,
        item.email,
        item.submittedAt,
        item.stage,
        item.releasedStage,
        ...REVIEW_ROUNDS.map((round) => {
          const { average } = item.rounds[round];
          return average === null ? null : Math.round(average * 100) / 100;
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
