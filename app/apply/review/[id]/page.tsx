import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireOfficer } from '@/lib/portal/access';
import { stageLabels } from '@/lib/portal/form/defaults';
import { loadCycle, loadPortal } from '@/lib/portal/form/load';
import { roundFor } from '@/lib/portal/stages';
import { REVIEW_ROUNDS } from '@/lib/portal/types';

import { ReviewShell } from '../_components/review-shell';
import { filtersToSearch, parseFilters, toParams } from '../_lib/address';
import { orderAround } from '../_lib/list';
import { loadDetail, loadList } from '../_lib/load';
import '../applicant.css';
import { Activity } from './_components/activity';
import { AnswerList } from './_components/answers';
import { ApplicantBar } from './_components/applicant-bar';
import { ContactLine } from './_components/contact-line';
import { EmailList } from './_components/email-list';
import { fileUrl, isPdf } from './_components/file-link';
import { History } from './_components/history';
import { StageControl } from './_components/stage-control';
import { Workspace } from './_components/workspace';
import { unscoredByRound } from './_lib/queue';
import { arrangeAnswers } from './_lib/reading';

// No name in the title: titles end up in browser history and analytics.
export const metadata: Metadata = { title: 'Applicant | Review' };

/** "Resend email" waits for the mail service. */
export const maxDuration = 60;

export default async function ApplicantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await requireOfficer();
  const { id } = await params;
  const query = toParams(await searchParams);
  const filters = parseFilters(query);
  const roundIn = (name: string) =>
    REVIEW_ROUNDS.find((round) => round === query.get(name)) ?? null;

  const [application, portal] = await Promise.all([
    loadDetail(viewer, id, { reveal: roundIn('reveal') }),
    loadPortal(),
  ]);
  if (!application) notFound();

  const isCurrentCycle = portal.cycle?.id === application.cycleId;
  const idsReadAt = new Date().toISOString();
  const [cycle, items] = isCurrentCycle
    ? [
        portal.cycle,
        await loadList(viewer, application.cycleId, {
          showAverages: filters.showAverages,
        }),
      ]
    : [await loadCycle(application.cycleId), []];

  const labels = stageLabels(cycle);
  const isAdmin = viewer.officer === 'admin';
  const { answers, files, emails } = application;
  const reading = arrangeAnswers({
    ...application,
    currentForm: cycle?.sections ?? null,
  });
  const resumeKey =
    reading.contacts.find(({ question }) => question.type === 'file')?.question
      .key ?? null;
  const resume = resumeKey ? files[String(answers[resumeKey])] : undefined;
  const pane =
    resume && isPdf(resume)
      ? { url: fileUrl(resume), filename: resume.filename }
      : null;
  const place = {
    id,
    order: orderAround(items, filters, id),
    filters: filtersToSearch(filters),
    round:
      roundIn('round') ??
      (filters.stage && roundFor(filters.stage)) ??
      roundFor(application.stage),
    isOneRound: filters.stage !== null,
  };

  return (
    <ReviewShell viewer={viewer} active={null} applicationId={id}>
      <ApplicantBar
        key={id}
        name={application.name}
        facts={reading.isInBar ? reading.facts : ''}
        place={place}
      />
      <Workspace
        key={`workspace-${id}`}
        resume={pane}
        userId={viewer.userId}
        place={place}
        unscoredIds={unscoredByRound(items)}
        idsReadAt={idsReadAt}
        reviews={application.reviews}
        initialRound={place.round ?? application.shownRound}
        isDecided={roundFor(application.stage) === null}
        isAdmin={isAdmin}
        answers={
          <>
            <ContactLine
              reading={reading}
              email={application.email}
              submittedAt={application.submittedAt}
              answers={answers}
              files={files}
              resumeKey={pane && resumeKey}
            />
            <AnswerList reading={reading} answers={answers} files={files} />
          </>
        }
      >
        <StageControl
          applicationId={id}
          stage={application.stage}
          releasedStage={application.releasedStage}
          releasedAt={application.releasedAt}
          labels={labels}
          isAdmin={isAdmin}
          isCurrentCycle={isCurrentCycle}
          userId={viewer.userId}
        />
        <Activity
          hasFailedEmail={emails.some(
            ({ status }) => status === 'failed' || status === 'unknown',
          )}
        >
          <EmailList
            applicationId={id}
            emails={emails}
            labels={labels}
            isAdmin={isAdmin}
            userId={viewer.userId}
          />
          <History entries={application.history} labels={labels} />
        </Activity>
      </Workspace>
    </ReviewShell>
  );
}
