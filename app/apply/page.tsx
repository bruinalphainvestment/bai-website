import type { Metadata, ResolvingMetadata } from 'next';

import { getViewer } from '@/lib/portal/access';
import { getMine, type MyApplication } from '@/lib/portal/data/applications';
import { portalUrl } from '@/lib/portal/env';
import { cycleState } from '@/lib/portal/form/cycle-state';
import { loadPortal, type Landing } from '@/lib/portal/form/load';
import { hasUnsubmittedChanges, progressOf } from '@/lib/portal/form/progress';
import {
  count,
  pacificDay,
  pacificMoment,
  pacificTime,
} from '@/lib/portal/format';
import type { Cycle, CycleState, Viewer } from '@/lib/portal/types';

import { ArrowIcon } from './_components/icons';
import { Link } from './_components/link';
import { PortalHeader } from './_components/portal-header';
import { SignInButton } from './_components/sign-in-button';

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  // The main site's share image, set in Sanity.
  const images = (await parent).openGraph?.images ?? [];
  const landing = await loadPortal()
    .then((portal) => portal.landing)
    .catch(() => null);
  const title = landing?.heading ?? 'Apply to Bruin Alpha Investment at UCLA';
  const description = landing?.subheading ?? undefined;
  const url = portalUrl();
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph: {
      title,
      description,
      url,
      siteName: 'Bruin Alpha Investment',
      locale: 'en_US',
      type: 'website',
      images,
    },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}

type Search = { signin?: string | string[]; error?: string | string[] };

export default async function LandingPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const [viewer, { landing, cycle }, search] = await Promise.all([
    getViewer(),
    loadPortal(),
    searchParams,
  ]);
  const application = viewer && cycle ? await getMine(viewer, cycle.id) : null;
  const state = cycle ? cycleState(cycle, new Date()) : null;

  return (
    <>
      <PortalHeader viewer={viewer} />
      <main id="main-content">
        <section className="ap-on-navy">
          <div className="ap-shell grid gap-x-16 gap-y-10 pt-10 pb-12 md:pt-16 md:pb-16 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-x-24">
            <div>
              <h1 className="ap-display text-[clamp(2.625rem,1.4rem+5vw,5.25rem)]">
                {landing.heading}
              </h1>
              {landing.subheading ? (
                <p className="ap-lead ap-muted ap-prose mt-6 max-w-[56ch]">
                  {landing.subheading}
                </p>
              ) : null}
            </div>

            <div className="border-t border-gold-start pt-6 lg:mt-3 lg:self-start">
              {search.signin === 'failed' && !viewer ? (
                <SignInFailure
                  code={search.error}
                  email={landing.contactEmail}
                />
              ) : null}
              <Window
                viewer={viewer}
                landing={landing}
                cycle={cycle}
                state={state}
                application={application}
              />
            </div>
          </div>
        </section>

        {landing.steps.length > 0 ? (
          <section className="ap-shell pt-12 md:pt-16">
            <h2 className="ap-display ap-subtitle mb-6 md:mb-8">
              Selection process
            </h2>
            <Steps steps={landing.steps} />
          </section>
        ) : null}
      </main>
    </>
  );
}

/** Safari's screen reader drops the numbers of a list without markers. */
function Steps({ steps }: { steps: Landing['steps'] }) {
  return (
    <ol role="list" className="ap-steps">
      {steps.map(({ key, title, body }, index) => (
        <li key={key} className="ap-step">
          <span className="ap-step-number">{index + 1}</span>
          <div>
            <h3 className="font-semibold">{title}</h3>
            {body ? <p className="ap-muted ap-prose mt-1">{body}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function SignInFailure({
  code,
  email,
}: {
  code: Search['error'];
  email: string;
}) {
  return (
    <p role="alert" className="ap-error-text mb-6 font-semibold">
      {code === 'account_not_linked' ? (
        <>
          Another Google account is already registered with this email address.
          Email us at{' '}
          <a href={`mailto:${email}`} className="ap-link break-words">
            {email}
          </a>
          .
        </>
      ) : code === 'email_not_verified' ? (
        'Google has not verified this email address. Verify it with Google, then sign in again.'
      ) : (
        'Sign-in failed. Try again.'
      )}
    </p>
  );
}

/** When applications are open, and the one thing to do next. */
function Window({
  viewer,
  landing,
  cycle,
  state,
  application,
}: {
  viewer: Viewer | null;
  landing: Landing;
  cycle: Cycle | null;
  state: CycleState | null;
  application: MyApplication | null;
}) {
  return (
    <>
      {cycle ? <Dates cycle={cycle} state={state} /> : null}

      {state === 'open' && cycle ? null : (
        <p className="ap-prose ap-lead mt-4 first:mt-0">
          {state === 'closed' ? landing.closedMessage : landing.upcomingMessage}
        </p>
      )}

      {viewer ? (
        <NextStep cycle={cycle} state={state} application={application} />
      ) : (
        <SignIn landing={landing} state={state} />
      )}

      {viewer?.officer ? (
        <p className="mt-4">
          <Link href="/review" className="ap-text-button">
            Review applications
          </Link>
        </p>
      ) : null}
    </>
  );
}

function Dates({ cycle, state }: { cycle: Cycle; state: CycleState | null }) {
  const { title, opensAt, closesAt } = cycle;
  const [verb, date] =
    state === 'upcoming'
      ? ['open', opensAt]
      : [state === 'closed' ? 'closed' : 'close', closesAt];

  if (!date) {
    return (
      <h2 className="ap-display ap-subtitle">
        {state === 'open' ? `${title} applications are open` : title}
      </h2>
    );
  }
  return (
    <h2>
      <span className="ap-muted block">
        {title} applications {verb}
      </span>{' '}
      <span className="ap-display mt-1 block text-[clamp(1.875rem,1.6rem+1vw,2.25rem)]">
        {pacificDay(date)}
      </span>{' '}
      <span className="mt-1 block">{pacificTime(date)}</span>
    </h2>
  );
}

function SignIn({
  landing,
  state,
}: {
  landing: Landing;
  state: CycleState | null;
}) {
  // Before applications open there is nothing for an applicant to sign in to;
  // officers use the link in the header.
  if (state !== 'open' && state !== 'closed') return null;
  const help =
    state === 'open'
      ? landing.signInHelp
      : 'Sign in with the Google account you used to apply.';
  return (
    <div className="mt-7">
      <SignInButton
        next={state === 'open' ? '/form' : '/status'}
        label={
          state === 'open' ? 'Continue with Google' : 'Sign in to view status'
        }
      />
      <div className="mt-4 text-[0.9375rem]">
        {help ? <p className="ap-muted">{help}</p> : null}
        <p>
          <Link
            href="/privacy"
            className="ap-quiet-link inline-flex min-h-11 items-center"
          >
            Privacy policy
          </Link>
        </p>
      </div>
    </div>
  );
}

function NextStep({
  cycle,
  state,
  application,
}: {
  cycle: Cycle | null;
  state: CycleState | null;
  application: MyApplication | null;
}) {
  if (!cycle) return null;

  if (application?.submittedAt) {
    const hasNews =
      application.releasedStage !== null &&
      application.releasedStage !== 'applied';
    const hasChanges = hasUnsubmittedChanges(
      cycle.sections,
      application.answers,
      application.submittedAnswers,
    );
    return (
      <div className="mt-6">
        <p>
          {hasNews
            ? 'The status of your application has changed.'
            : `Submitted ${pacificMoment(application.submittedAt)}.`}
        </p>
        <ButtonLink href="/status">View application status</ButtonLink>
        {state === 'open' && !hasNews ? (
          <p className="mt-2">
            {hasChanges ? (
              <span className="mt-4 block">You have unsubmitted changes.</span>
            ) : null}
            <Link href="/form" className="ap-text-button">
              {hasChanges ? 'Review changes' : 'Edit application'}
            </Link>
          </p>
        ) : null}
      </div>
    );
  }

  if (state === 'open') {
    const { answered, questions } = progressOf(
      cycle.sections,
      application?.answers ?? {},
    );
    return (
      <div className="mt-6">
        {answered > 0 ? (
          <p>
            You have answered {answered} of {count(questions, 'question')}.
          </p>
        ) : null}
        <ButtonLink href="/form">
          {answered > 0 ? 'Continue application' : 'Start application'}
        </ButtonLink>
      </div>
    );
  }

  if (state === 'closed' && application) {
    return (
      <p className="mt-6">
        You started an application but did not submit it.{' '}
        <Link href="/status" className="ap-link">
          View details
        </Link>
      </p>
    );
  }
  return null;
}

function ButtonLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className="ap-button mt-5 w-full">
      {children}
      <ArrowIcon />
    </Link>
  );
}
