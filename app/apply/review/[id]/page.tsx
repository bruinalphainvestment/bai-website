import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireOfficer } from '@/lib/portal/access';
import { loadCycle, loadPortal } from '@/lib/portal/form/load';
import { formatDayAndTime } from '@/lib/portal/format';
import { REVIEW_ROUNDS } from '@/lib/portal/types';

import { ReviewShell } from '../_components/review-shell';
import {
  filtersToSearch,
  orderAround,
  parseFilters,
  toParams,
} from '../_lib/list';
import { loadDetail, loadList } from '../_lib/load';
import { roundOfStage, stageLabels } from '../_lib/stages';
import { AnswerList } from './_components/answers';
import { ApplicantBar } from './_components/applicant-bar';
import { EmailList } from './_components/email-list';
import { FileLink, fileUrl, isPdf } from './_components/file-link';
import { History } from './_components/history';
import { StageControl } from './_components/stage-control';
import { Workspace } from './_components/workspace';

// No name in the title: titles end up in browser history and analytics.
export const metadata: Metadata = { title: 'Applicant | Review' };

/** "Send again" waits for the mail service. */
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
  const [resume] = application.form
    .flatMap((section) => section.questions)
    .filter(({ type }) => type === 'file')
    .flatMap(({ key }) => {
      const file = application.files[String(application.answers[key])];
      return file ? [file] : [];
    });

  return (
    <ReviewShell viewer={viewer} active={null} applicationId={id}>
      <ApplicantBar
        key={id}
        id={id}
        name={application.name}
        order={orderAround(items, filters, id)}
        filters={filtersToSearch(filters)}
      />
      <Workspace
        key={`workspace-${id}`}
        resume={
          resume && isPdf(resume)
            ? { url: fileUrl(resume), filename: resume.filename }
            : null
        }
        userId={viewer.userId}
        applicationId={id}
        reviews={application.reviews}
        initialRound={
          roundIn('round') ?? filters.todo ?? roundOfStage(application.stage)
        }
        isAdmin={isAdmin}
        answers={
          <>
            <div className="mb-6">
              <p className="wrap-anywhere">
                <a href={`mailto:${application.email}`} className="ap-link">
                  {application.email}
                </a>
              </p>
              <p className="ap-muted rv-small mt-1">
                Submitted {formatDayAndTime(application.submittedAt)}
              </p>
              {resume ? (
                // On a wide screen the answer below, or the pane, already shows it.
                <p className="mt-3 lg:hidden">
                  <a
                    href={fileUrl(resume)}
                    className="rv-button"
                    {...(isPdf(resume)
                      ? { target: '_blank', rel: 'noopener' }
                      : { download: resume.filename })}
                  >
                    {isPdf(resume) ? 'Open resume' : 'Download resume'}
                  </a>
                </p>
              ) : null}
              {resume && !isPdf(resume) ? (
                <p className="rv-notice rv-small mt-3">
                  The resume is a Word file, which a browser can’t show.{' '}
                  <FileLink file={resume} />
                </p>
              ) : null}
            </div>
            <AnswerList
              form={application.form}
              answers={application.answers}
              files={application.files}
            />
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
        />
        <EmailList
          applicationId={id}
          emails={application.emails}
          labels={labels}
          isAdmin={isAdmin}
        />
        <History entries={application.history} labels={labels} />
        <p className="rv-section rv-small ap-muted max-lg:hidden">
          <kbd className="rv-key">j</kbd> next, <kbd className="rv-key">k</kbd>{' '}
          previous, <kbd className="rv-key">1</kbd> to{' '}
          <kbd className="rv-key">5</kbd> to score
        </p>
      </Workspace>
    </ReviewShell>
  );
}
