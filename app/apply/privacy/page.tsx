import type { Metadata } from 'next';

import { getViewer } from '@/lib/portal/access';
import { loadContactEmail } from '@/lib/portal/form/current';

import { PortalHeader } from '../_components/portal-header';

export const metadata: Metadata = {
  title: 'Privacy policy | Bruin Alpha Investment at UCLA',
};

type Section = { heading: string; body: React.ReactNode };

const sectionsFor = (contactEmail: string): Section[] => [
  {
    heading: 'Information we collect',
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          Your name, email address, profile photo, and Google account ID, which
          Google provides when you sign in. We never see your Google password.
        </li>
        <li>
          Your application: your answers and the files you upload, such as your
          resume.
        </li>
      </ul>
    ),
  },
  {
    heading: 'How we use your information',
    body: (
      <>
        <p>
          The club’s officers read your application to make membership
          decisions. They can read it once you submit it. We use your email
          address to send you updates about your application.
        </p>
        <p>
          Officers record scores, notes, and the stage of your application. The
          portal also keeps a history of changes to your application and of the
          emails sent to you. Officers can download applications as a
          spreadsheet.
        </p>
        <p>We do not sell your information or use it for advertising.</p>
      </>
    ),
  },
  {
    heading: 'Where your information is stored',
    body: (
      <>
        <p>
          Your files are stored with Vercel, which also hosts the portal. Your
          answers are stored in a database operated by Neon. Cloudflare delivers
          our emails, and Google handles sign-in.
        </p>
        <p>
          The portal can see your IP address when you visit, and Vercel
          processes it in its request logs. Vercel also counts page views and
          measures how quickly pages load. Your answers are never part of this
          data.
        </p>
      </>
    ),
  },
  {
    heading: 'Retention, access, and deletion',
    body: (
      <>
        <p>
          Your status page shows the application you submitted in the current
          cycle. It does not show earlier cycles.
        </p>
        <p>
          We keep applications after the decision until the applicant asks us to
          delete them. To request a copy of all information we hold about you,
          or to have it deleted, email{' '}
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
      <main id="main-content" className="ap-shell pt-10 md:pt-16">
        <div className="max-w-[42rem]">
          <h1 className="ap-display ap-title">Privacy policy</h1>
          {sectionsFor(contactEmail).map(({ heading, body }) => (
            <section
              key={heading}
              className="mt-8 border-t border-[var(--ap-hairline)] pt-6"
            >
              <h2 className="ap-display ap-subtitle">{heading}</h2>
              <div className="mt-3 space-y-3">{body}</div>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
