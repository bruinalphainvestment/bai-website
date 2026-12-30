import type { Metadata } from 'next';

import { requireViewer } from '@/lib/portal/access';
import { getMine, type MyApplication } from '@/lib/portal/data/applications';
import { cycleState } from '@/lib/portal/form/cycle-state';
import { loadPortal } from '@/lib/portal/form/load';
import { hasUnsubmittedChanges, progressOf } from '@/lib/portal/form/progress';
import { count, pacificMoment } from '@/lib/portal/format';
import type {
  Answers,
  Cycle,
  CycleState,
  FormSection,
  Stage,
} from '@/lib/portal/types';

import { AnswerList } from '../_components/answer-list';
import { ArrowIcon, ChevronIcon } from '../_components/icons';
import { Link } from '../_components/link';
import { Progress, type ProgressStep } from './_components/progress';
import { StageAction } from './_components/stage-action';

export const metadata: Metadata = {
  title: 'Application status | Bruin Alpha Investment at UCLA',
};

/**
 * Reads `releasedStage` and nothing else about where an application stands.
 * This page is all server-rendered, so nothing more reaches the browser.
 */
export default async function StatusPage() {
  const viewer = await requireViewer();
  const { landing, cycle } = await loadPortal();
  const application = cycle ? await getMine(viewer, cycle.id) : null;
  const state = cycle ? cycleState(cycle, new Date()) : 'upcoming';

  if (!cycle || !application?.submittedAt || !application.submittedAnswers) {
    return (
      <NotSubmitted
        cycle={cycle}
        state={state}
        application={application}
        email={viewer.email}
        contactEmail={landing.contactEmail}
        upcomingMessage={landing.upcomingMessage}
      />
    );
  }

  const stage = application.releasedStage ?? 'applied';
  // Asking for edits next to a decision would be unkind, and of no use.
  const canEdit = state === 'open' && isUndecided(stage);
  return (
    <>
      <StageMessage stage={stage} cycle={cycle} />
      <div className="ap-shell">
        {canEdit &&
        hasUnsubmittedChanges(
          cycle.sections,
          application.answers,
          application.submittedAnswers,
        ) ? (
          <div className="ap-notice mt-10 max-w-[44rem]">
            <p className="font-semibold">You have unsubmitted changes.</p>
            <p>Officers have the version below, without those changes.</p>
            <Link href="/form?step=review" className="ap-text-button">
              Review and resubmit
            </Link>
          </div>
        ) : null}
        <section className="mt-10 max-w-[44rem]">
          <div className="flex flex-wrap items-center justify-between gap-x-8">
            <p>Submitted {pacificMoment(application.submittedAt)}.</p>
            {canEdit ? (
              <Link href="/form" className="ap-text-button">
                Edit application
              </Link>
            ) : null}
          </div>
          <Answered
            summary="Submitted application"
            sections={application.submittedForm ?? cycle.sections}
            answers={application.submittedAnswers}
            files={application.files}
          />
        </section>
      </div>
    </>
  );
}

function StageMessage({ stage, cycle }: { stage: Stage; cycle: Cycle }) {
  const copy = cycle.stages[stage];
  const isOffer = stage === 'accepted';
  return (
    <section className={isOffer ? 'ap-on-navy' : undefined}>
      <div
        className={`ap-shell pt-10 md:pt-16 ${isOffer ? 'pb-12 md:pb-16' : ''}`}
      >
        <h1
          className={`ap-display ${
            isOffer ? 'text-[clamp(2.625rem,1.6rem+4vw,4.5rem)]' : 'ap-title'
          }`}
        >
          {copy.heading}
        </h1>
        <p className="ap-lead ap-prose mt-5 max-w-[56ch]">{copy.body}</p>
        <StageAction copy={copy} />
        {isUndecided(stage) ? (
          <div className="mt-10">
            <h2 className="sr-only">Application progress</h2>
            <Progress steps={progressFor(stage, cycle)} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The stages before a decision, in order. */
const PATH: Stage[] = ['applied', 'coffeeChat', 'finalRound'];

function isUndecided(stage: Stage): boolean {
  return PATH.includes(stage);
}

/** Shown only before a decision, so it never says how someone got to one. */
function progressFor(stage: Stage, cycle: Cycle): ProgressStep[] {
  const current = PATH.indexOf(stage);
  return [
    ...PATH.map((each, index) => ({
      key: each,
      title: cycle.stages[each].label,
      state:
        index < current
          ? ('done' as const)
          : index === current
            ? ('current' as const)
            : ('upcoming' as const),
    })),
    { key: 'decision', title: 'Decision', state: 'upcoming' as const },
  ];
}

function Answered({
  summary,
  sections,
  answers,
  files,
}: {
  summary: string;
  sections: FormSection[];
  answers: Answers;
  files: MyApplication['files'];
}) {
  return (
    <details className="ap-details mt-4">
      <summary>
        {summary}
        <ChevronIcon />
      </summary>
      <div className="grid gap-12 pt-6 pb-2">
        {sections.map((section) => (
          <section key={section.key}>
            <h3 className="ap-display ap-subtitle mb-4">{section.title}</h3>
            <AnswerList
              questions={section.questions}
              answers={answers}
              files={files}
            />
          </section>
        ))}
      </div>
    </details>
  );
}

/** For someone who hasn't applied, or not with this account. */
function NotSubmitted({
  cycle,
  state,
  application,
  email,
  contactEmail,
  upcomingMessage,
}: {
  cycle: Cycle | null;
  state: CycleState;
  application: MyApplication | null;
  email: string;
  contactEmail: string;
  upcomingMessage: string;
}) {
  const { answered, questions } = progressOf(
    cycle?.sections ?? [],
    application?.answers ?? {},
  );
  const hasStarted = answered > 0;

  let heading = 'Application status';
  let body = upcomingMessage;
  if (cycle && state === 'open') {
    heading = hasStarted
      ? 'Your application has not been submitted'
      : 'You have not started an application';
    body = hasStarted
      ? `You have answered ${answered} of ${count(questions, 'question')}.`
      : 'Your status will appear here after you submit an application.';
    if (cycle.closesAt) {
      body += ` Applications close ${pacificMoment(cycle.closesAt)}.`;
    }
  } else if (cycle && state === 'closed') {
    heading = hasStarted
      ? 'Your application was not submitted'
      : 'No application on file';
    body = hasStarted
      ? `You started an application but did not submit it before ${cycle.title} applications closed.`
      : `${cycle.title} applications are closed.`;
  }

  return (
    <div className="ap-shell pt-10 md:pt-16">
      <h1 className="ap-display ap-title">{heading}</h1>
      <p className="ap-lead ap-prose mt-5 max-w-[52ch]">{body}</p>
      {state === 'open' ? (
        <Link href="/form" className="ap-button mt-8 max-[26rem]:w-full">
          {hasStarted ? 'Continue application' : 'Start application'}
          <ArrowIcon />
        </Link>
      ) : null}
      <p className="ap-muted mt-8 max-w-[60ch]">
        You are signed in as <span className="break-all">{email}</span>. If you
        applied with a different account, sign out and sign in with that
        account. For questions, email us at{' '}
        <a href={`mailto:${contactEmail}`} className="ap-link break-all">
          {contactEmail}
        </a>
        .
      </p>
      {cycle && application && hasStarted && state === 'closed' ? (
        <div className="mt-10 max-w-[44rem]">
          <Answered
            summary="Unsubmitted answers"
            sections={cycle.sections}
            answers={application.answers}
            files={application.files}
          />
        </div>
      ) : null}
    </div>
  );
}
