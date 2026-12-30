import type { Metadata } from 'next';

import { getViewer } from '@/lib/portal/access';

import { loadContactEmail } from '../_components/contact-email';
import { PortalHeader } from '../_components/portal-header';

export const metadata: Metadata = {
  title: 'Privacy | Bruin Alpha Investment at UCLA',
};

type Section = { heading: string; body: React.ReactNode };

const sectionsFor = (contactEmail: string): Section[] => [
  {
    heading: 'What we collect',
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          Your name, email address, profile photo and Google account ID, which
          Google gives us when you sign in. We never see your Google password.
        </li>
        <li>
          Your application: your answers and the files you upload, such as your
          resume.
        </li>
      </ul>
    ),
  },
  {
    heading: 'What we use it for',
    body: (
      <>
        <p>
          The club’s officers read your application to run recruiting. They can
          read it once you submit it. We use your email address to send you
          updates about it.
        </p>
        <p>
          Officers add scores, notes and the stage your application is at. This
          site also keeps a history of changes to your application and of the
          emails we sent you. Officers can download applications as a
          spreadsheet.
        </p>
        <p>We don’t sell your information or use it for ads.</p>
      </>
    ),
  },
  {
    heading: 'Where it’s kept',
    body: (
      <>
        <p>
          Your files are stored with Vercel, which also hosts this site. Your
          answers are in a database run by Neon. Cloudflare delivers our emails,
          and Google handles signing in.
        </p>
        <p>
          Like most websites, this one can see your IP address when you visit.
          Vercel handles it in its request logs. Vercel also counts page views
          and measures how fast pages load. Your answers are never part of that.
        </p>
      </>
    ),
  },
  {
    heading: 'Seeing or deleting it',
    body: (
      <>
        <p>
          Your status page shows what you submitted in the current application
          round. It doesn’t show earlier rounds.
        </p>
        <p>
          We keep applications after the decision, until someone asks us to
          delete theirs. To get a copy of everything we have about you, or to
          have it deleted, email{' '}
          <a href={`mailto:${contactEmail}`} className="ap-link break-words">
            {contactEmail}
          </a>
          .
        </p>
      </>
    ),
  },
];

export default async function PrivacyPage() {
  const [viewer, contactEmail] = await Promise.all([
    getViewer(),
    loadContactEmail(),
  ]);
  return (
    <>
      <PortalHeader viewer={viewer} />
      <main id="main-content" className="ap-shell pt-14 md:pt-24">
        <div className="max-w-[40rem]">
          <h1 className="ap-display ap-title">
            What we do with your information
          </h1>
          {sectionsFor(contactEmail).map(({ heading, body }) => (
            <section key={heading} className="mt-12">
              <h2 className="ap-display ap-subtitle">{heading}</h2>
              <div className="mt-4 space-y-4">{body}</div>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
