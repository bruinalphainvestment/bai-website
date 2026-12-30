# Applicant Portal

Lives at `https://apply.bruinalphainvestment.com`, in the same Next.js app as the main site.

## Where data lives

| Data                                         | Where                                            | Why                                                   |
| :------------------------------------------- | :----------------------------------------------- | :---------------------------------------------------- |
| Questions, dates, page copy, stage messages  | Sanity (`applicationCycle`, `applicationPortal`) | Officers edit it in the Studio                        |
| Answers, stages, scores, notes, officer list | Neon Postgres (`portal_*` tables)                | The Sanity dataset is **public**: anyone can query it |
| Resumes and other uploads                    | Vercel Blob, private store                       | Served only through a route that checks who is asking |

Never put an applicant's data or an officer's email in Sanity, in this repo (it is public), or in a log line.

## Routing

`middleware.ts` looks at the host. On `apply.*` every page path `/x` is rewritten to `/apply/x`, so links inside the portal are written without the prefix (`/form`, never `/apply/form`). On any other host `/apply/*` redirects to the portal. Locally use `http://apply.localhost:3000`.

| Path                 | Who       | What                                                           |
| :------------------- | :-------- | :------------------------------------------------------------- |
| `/`                  | anyone    | Landing: dates, steps, sign in or continue                     |
| `/form`              | signed in | The application, autosaved                                     |
| `/status`            | signed in | Stage and decision, as released                                |
| `/privacy`           | anyone    | What is collected and who sees it (Google sign-in requires it) |
| `/review`            | officers  | Applicant list, filters, moving several applicants, CSV        |
| `/review/[id]`       | officers  | Answers, resume, scores, notes, stage                          |
| `/review/release`    | admins    | Shows applicants their stage and emails them                   |
| `/review/officers`   | admins    | Who may review                                                 |
| `/api/auth/*`        |           | Sign-in (better-auth, Google)                                  |
| `/api/portal/files`  | signed in | Upload; `/api/portal/files/[id]` serves one file               |
| `/api/portal/export` | officers  | CSV                                                            |

## Where the code is

| Where                           | What                                                                                                                                                                                                      |
| :------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/portal/data/`              | Every query. `applications.ts` is the applicant's own; for officers, `applicants.ts` reads, `review.ts` writes scores and stages, `release.ts` releases, `seen.ts` compares with the stage they saw       |
| `lib/portal/form/`              | The form: `current.ts` loads the cycle, `validate.ts` checks answers, `answers.ts` compares them, `progress.ts` says how far along someone is                                                             |
| `lib/portal/format.ts`          | How dates, counts and sizes are written                                                                                                                                                                   |
| `lib/portal/stages.ts`          | Which round belongs to which stage, and what rounds are called                                                                                                                                            |
| `app/apply/form/_lib/`          | Autosave in the browser: `draft-store.ts` decides what to send, `writes.ts` and `merge.ts` say what a reply means, `uploads.ts` sends files                                                               |
| `app/apply/form/_lib/handle.ts` | Autosave on the server, with `answer-write.ts`                                                                                                                                                            |
| `app/apply/review/_lib/`        | `review-store.ts` saves reviews, `draft.ts` joins two versions, `load.ts` hides what an officer may not see yet, `list.ts` filters and sorts, `address.ts` is the list's address, `ticks.ts` who's ticked |
| `app/apply/review/[id]/_lib/`   | One applicant's page: `queue.ts` picks who is scored next, `reading.ts` arranges the answers                                                                                                              |
| `app/apply/_lib/`               | Signing out, and what is kept in the browser tab until it is saved                                                                                                                                        |
| `tests/portal/`                 | The browser tests. `officers.ts` has the people and the steps that the `officer-*.spec.ts` files share                                                                                                    |

## Rules the code keeps

1. **Every** server action, route handler and portal page checks access itself, through `lib/portal/access.ts`. Middleware is routing, not security.
2. An applicant can read and write only their own application. Someone else's id returns 404, never 403.
3. Officers see an application only once it is submitted, and see `submittedAnswers`, never the live draft.
4. `stage` is internal. Applicants see `releasedStage`, which changes only when an admin releases it. Nothing sent to an applicant's browser may contain `stage`, scores, notes or reviewer names.
5. Saving and submitting are refused on the server outside the open window. A submitted application can be edited and resubmitted until the close date.
6. Submitting stores the form as it was (`submittedForm`), so later edits in Sanity never break an old application.
7. An email is recorded before it is sent. A resubmission or a bulk resend never sends one twice; a new release always sends one. An email that may have arrived shows as `unknown`, and only an admin's retry of that one email sends it again. One left in the queue for over two minutes shows as `failed`. The bulk resend covers confirmations (`received`) and the status update for the released stage.
8. An officer can't see, score, move, release or export their **own** application. To them it looks like it doesn't exist, though they still have `/status` like any applicant.
9. A database error is thrown on without the query's values (`lib/portal/db/safe.ts`), because Next prints what nobody catches. Reach the database only through `getDb()`.
10. Every write from an open page names the account the page was made for, and is refused when someone else has signed in since. Sessions keep no IP address or browser.
11. Every upload to Blob and every read from it is counted first (`portal_transfer`), and refused once a limit is reached: see below. An upload's row keeps the file's pathname until Blob confirms that the file is gone, so none is lost track of.
12. Submitting what officers already have, with the same form, is a success that writes nothing and adds nothing to the history. `showInList` is not part of the form here (`withoutMarks`).
13. An applicant's page opens on the round its address names, else the stage filter's, else that of the applicant's stage. "Next unscored" stays in that round. It goes to the next applicant in the list as it was whose stage is in that round and whom the officer hasn't scored. Only a list without a stage filter goes on to the next round.
14. A stage change carries the stage the officer saw, for one applicant or several. If another officer has moved the applicant since, nothing changes and the officer is told.

## Limits of the free plans

| Service             | What it allows                                                   | What the portal does                                                                                                                                     |
| :------------------ | :--------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel Blob (Hobby) | 1 GB stored. A month: 2,000 uploads, 10,000 reads and 10 GB read | Going over any of them locks the store for 30 days, and then officers can't open resumes. The portal stops first: see below                              |
| Sanity (free)       | 250,000 uncached reads a month                                   | Saves, uploads and submits on one server share one fresh read of the cycle for 15 seconds, so a change to dates or questions can take that long to count |

The limits for Blob are at the top of `lib/portal/data/usage.ts`. A month is the last 31 days.

|         | One person                                          | Everyone together                                                                                                                          |
| :------ | :-------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| Uploads | 30 in 24 hours, 40 a month, 20 stored files         | 1,800 a month and 900 MB stored. On a paid plan, `PORTAL_MAX_UPLOADS_PER_MONTH` (optional) replaces the 1,800 without a change to the code |
| Reads   | 30 in 24 hours for an applicant, 500 for an officer | Applicants are stopped at 7,000 or 7 GB a month. Officers aren't, so they keep the rest                                                    |

Browsers never keep a file (`no-store`), because applicants use shared computers. `storageNotice(viewer)` tells officers when 70% of a limit is used. When uploads are refused for everyone, the Vercel log says `[portal] uploads are refused`, with the limit that was reached. What to do then is in [HANDOFF.md](./HANDOFF.md#scenario-f-uploads-are-refused).

## Working on it

- `bun run dev:portal` runs it at `http://apply.localhost:3000` with a database in `.portal-dev/`, sign-in by email and password, and a sample cycle. `PORTAL_FIXTURE=upcoming|open|closed` picks its state. These switches work only at a localhost address, never on Vercel.
- `bun run test` runs the unit tests against an in-memory Postgres. `bunx playwright test -c playwright.portal.config.ts` runs the browser tests; with `PORTAL_E2E_BROWSER=webkit` they run in Safari's engine.
- After changing `lib/portal/db/schema.ts`: `bunx drizzle-kit generate`, commit the new file in `drizzle/`, then run `bun run portal:migrate` with the production `DATABASE_URL_UNPOOLED` before deploying.
- Page views may use the cached copy of the cycle. The form's own requests use `loadCurrentCycle()`, which shares a fresh read (`{ fresh: 'shared' }`). Anything that sends emails uses `loadCurrentCycle({ fresh: true })`, or `loadCycle(id, { fresh: true })` for an older cycle, so that it never sends old wording.
- `bun run portal:delete-person -- --email <email>` deletes one person's data when they ask. The procedure is in [HANDOFF.md](./HANDOFF.md#deleting-someones-application-data).
- The CSV gives times in Pacific time, like the pages.
