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
import { RisingPath, type PathStep } from '../_components/rising-path';
import { StageAction } from './_components/stage-action';
import { Welcome } from './_components/welcome';

export const metadata: Metadata = {
  title: 'Your status | Bruin Alpha Investment at UCLA',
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
          <div className="ap-notice mt-14 max-w-[44rem]">
            <p className="font-semibold">
              You have changes you haven’t resubmitted.
            </p>
            <p>The officers have the version below, without those changes.</p>
            <Link href="/form?step=review" className="ap-text-button">
              Review and resubmit
            </Link>
          </div>
        ) : null}
        <section className="mt-16 max-w-[44rem]">
          <p>Submitted {pacificMoment(application.submittedAt)}.</p>
          {canEdit ? (
            <p>
              <Link href="/form" className="ap-text-button">
                Edit your application
              </Link>
            </p>
          ) : null}
          <Answered
            summary="Your submission"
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
  if (stage === 'accepted') return <Welcome copy={copy} />;

  return (
    <section className="ap-shell pt-14 md:pt-24">
      <h1
        className={`ap-display max-w-[18ch] ${
          stage === 'rejected'
            ? 'ap-title'
            : 'text-[clamp(2.5rem,1.6rem+4vw,4.5rem)]'
        }`}
      >
        {copy.heading}
      </h1>
      <p className="ap-lead ap-prose mt-6 max-w-[52ch]">{copy.body}</p>
      <StageAction copy={copy} />
      {isUndecided(stage) ? (
        <div className="mt-14 min-[60rem]:mt-6">
          <h2 className="sr-only">Where your application is</h2>
          <RisingPath steps={pathFor(stage, cycle)} />
        </div>
      ) : null}
    </section>
  );
}

/** The stages before a decision, in order. */
const PATH: Stage[] = ['applied', 'coffeeChat', 'finalRound'];

function isUndecided(stage: Stage): boolean {
  return PATH.includes(stage);
}

/** Shown only before a decision, so it never says how someone got to one. */
function pathFor(stage: Stage, cycle: Cycle): PathStep[] {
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
    <details className="ap-details mt-6">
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

  let heading = 'Applications aren’t open yet';
  let body = upcomingMessage;
  if (cycle && state === 'open') {
    heading = hasStarted
      ? 'You haven’t submitted yet'
      : 'You haven’t started yet';
    body = hasStarted
      ? `You’ve answered ${answered} of ${count(questions, 'question')}.`
      : 'Your status will be here once you submit an application.';
    if (cycle.closesAt) {
      body += ` Applications close ${pacificMoment(cycle.closesAt)}.`;
    }
  } else if (cycle && state === 'closed') {
    heading = hasStarted
      ? 'Your application wasn’t submitted'
      : 'We don’t have an application from you';
    body = hasStarted
      ? `You started one, but ${cycle.title} applications closed before you submitted it.`
      : `${cycle.title} applications are closed.`;
  }

  return (
    <div className="ap-shell pt-14 md:pt-24">
      <h1 className="ap-display ap-title max-w-[20ch]">{heading}</h1>
      <p className="ap-lead ap-prose mt-5 max-w-[52ch]">{body}</p>
      {state === 'open' ? (
        <Link href="/form" className="ap-button mt-8 max-[26rem]:w-full">
          {hasStarted ? 'Continue your application' : 'Start your application'}
          <ArrowIcon />
        </Link>
      ) : null}
      <p className="ap-muted mt-8 max-w-[60ch]">
        You’re signed in as <span className="break-all">{email}</span>. If you
        applied with another account, sign out and use that one. Something not
        right? Email{' '}
        <a href={`mailto:${contactEmail}`} className="ap-link break-all">
          {contactEmail}
        </a>
        .
      </p>
      {cycle && application && hasStarted && state === 'closed' ? (
        <div className="mt-10 max-w-[44rem]">
          <Answered
            summary="Your unsubmitted answers"
            sections={cycle.sections}
            answers={application.answers}
            files={application.files}
          />
        </div>
      ) : null}
    </div>
  );
}
