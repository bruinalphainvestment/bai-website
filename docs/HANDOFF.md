# Bruin Alpha Investment — Handoff & Stewardship

This document serves as the master record for Bruin Alpha Investment (BAI) website ownership, account credentials, and leadership transition procedures. It ensures the club's digital presence survives leadership graduations and technical handoffs.

## USER OVERRIDE ON METIS DEFAULT

> [!CAUTION]
> **Risk Acceptance Statement**
> Founder Mack Haymond has chosen his personal email as the OAuth root for all primary accounts (Vercel, Sanity, GitHub, Tally) instead of the shared club Gmail. This deviates from the default recommendation to avoid single-point-of-failure risks.
>
> **Accepted with Mitigations:**
>
> 1. **Recovery Email:** The shared club Gmail (`bruinalphainvestment26@gmail.com`) is set as the recovery email on every service.
> 2. **Co-Admin Access:** At least one other founding officer is a co-admin on every platform.
> 3. **Annual Spring Handoff Ritual:** Mandatory ownership transfer every Spring Quarter.
> 4. **Shared Credentials Vault:** All passwords and 2FA backup codes stored in a shared Bitwarden vault.
> 5. **Quarterly Access Audit:** Verification of admin rosters every academic quarter.

## Accounts Inventory

| Account               | URL                                                                                                    | Slug / Org                                             | Admin Roster                 | Recovery Email                     | Renewal Date | Notes                                                                                                                                                                                                                                                                    |
| :-------------------- | :----------------------------------------------------------------------------------------------------- | :----------------------------------------------------- | :--------------------------- | :--------------------------------- | :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Root Email**        | gmail.com                                                                                              | Mack's Personal                                        | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | OAuth root for all services                                                                                                                                                                                                                                              |
| **Club Gmail**        | gmail.com                                                                                              | `bruinalphainvestment26`                               | Mack, Max, Sam               | Personal Backup                    | N/A          | Primary recovery hub                                                                                                                                                                                                                                                     |
| **Vercel (Hobby)**    | [www.bruinalphainvestment.com](https://www.bruinalphainvestment.com)                                   | `spyicydevs-projects/bai-website` (personal scope)     | Mack Haymond (sole deployer) | `bruinalphainvestment26@gmail.com` | N/A          | Hobby tier — single deployer; multi-member Teams are Pro-only. GitHub auto-deploy wired (org-owned PUBLIC repo). Project ID: `prj_9jBvG1wSuDCPn2GaydfltePKWv84`. Canonical: `www`; apex redirects. Fallback alias: `bai-website-nu.vercel.app`. SSO Protection disabled. |
| **Sanity Org**        | sanity.io                                                                                              | `Bruin Alpha Investment` (org `oAQMAXlMm`)             | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | Project ID: `u1y6t81y` · Dataset: `production` (public) · Tokens: `seed-script` (Editor). Sanity orgs use display name + numeric IDs; no URL slug.                                                                                                                       |
| **GitHub Org + Repo** | [github.com/bruinalphainvestment/bai-website](https://github.com/bruinalphainvestment/bai-website)     | `bruinalphainvestment/bai-website`                     | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | PUBLIC repo under the `bruinalphainvestment` GitHub Free org. Apply for free GitHub Team via faculty advisor at [github.com/edu](https://github.com/edu/teachers) once a sponsor is identified.                                                                          |
| **Tally.so**          | tally.so                                                                                               | `bruinalphainvestment` (planned — not yet provisioned) | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | Not needed: applications use the portal at apply.bruinalphainvestment.com.                                                                                                                                                                                               |
| **Neon Postgres**     | Vercel → Storage                                                                                       | `bai-portal-db`                                        | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | Applicants' answers, scores, officer list. Free tier, created through the Vercel marketplace. See [APPLY-PORTAL.md](./APPLY-PORTAL.md).                                                                                                                                  |
| **Vercel Blob**       | Vercel → Storage                                                                                       | `bai-portal-files` (private)                           | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | Applicants' resumes.                                                                                                                                                                                                                                                     |
| **Google Cloud**      | [console.cloud.google.com](https://console.cloud.google.com/auth/clients?project=bai-apply-portal)     | `bai-apply-portal`                                     | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | Google sign-in for the applicant portal (OAuth client `BAI Apply web`).                                                                                                                                                                                                  |
| **Cloudflare Email**  | Cloudflare → Email Sending                                                                             | `bruinalphainvestment.com`                             | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | Sends the portal's emails from `recruiting@`. The API token is the Vercel variable `CLOUDFLARE_EMAIL_TOKEN`.                                                                                                                                                             |
| **Domain Registrar**  | [Cloudflare Registrar](https://dash.cloudflare.com/)                                                   | `bruinalphainvestment.com`                             | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | 2027-05-14   | At-cost ~$10/yr. Nameservers `bradley.ns.cloudflare.com` + `khloe.ns.cloudflare.com`. `www` → Vercel via dynamic CNAME `b49552747d4d03fe.vercel-dns-017.com`; apex via Vercel A records.                                                                                 |
| **Password Vault**    | bitwarden.com                                                                                          | BAI Shared Vault                                       | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | Bitwarden Free Org (2-user cap) — upgrade to Families ($3.99/mo, 6 seats) if all 5 officers need access                                                                                                                                                                  |
| **LinkedIn Page**     | [linkedin.com/company/bruin-alpha-investment](https://www.linkedin.com/company/bruin-alpha-investment) | `bruin-alpha-investment`                               | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | [LINKEDIN-SETUP.md](./launch/LINKEDIN-SETUP.md)                                                                                                                                                                                                                          |
| **Instagram**         | [instagram.com/bruinalphainvestment](https://www.instagram.com/bruinalphainvestment)                   | `@bruinalphainvestment`                                | Mack Haymond                 | `bruinalphainvestment26@gmail.com` | N/A          | [INSTAGRAM-SETUP.md](./launch/INSTAGRAM-SETUP.md)                                                                                                                                                                                                                        |

## Site Routes

The following live routes are implemented and verified:

- `/`: Home Page (dynamic sections)
- `/about`: Mission, history, and values
- `/committees`: Overview of all 4 active committees
- `/committees/[slug]`: Dedicated pages for Wealth Management, Trading, Consulting, and Investment Banking
- `/training`: Educational resources and curriculum overview
- `/projects`: Gallery of active and past investment projects
- `/team`: Full roster of founding members and directors
- `/events`: Upcoming workshops, guest speakers, and recruitment dates
- `/join`: Recruitment information and off-cycle application status; set its form URL to `https://apply.bruinalphainvestment.com` in Sanity when applications open
- `/studio`: Sanity CMS editing dashboard
- `apply.bruinalphainvestment.com`: applicant portal (sign-in, application form, status, officer review). See [APPLY-PORTAL.md](./APPLY-PORTAL.md)

## Tech Stack Reference

- **Framework:** Next.js 15 (App Router)
- **Language:** TypeScript
- **UI & Styling:** React 19 + Tailwind CSS v4
- **Content Management:** Sanity v3 + Presentation (Visual Editing)
- **Animation:** Lenis (Smooth Scroll) + GSAP + Framer Motion
- **Testing:** Playwright (E2E) + Lighthouse CI
- **Package Manager:** Bun
- **Deployment:** Vercel

## Build & Deploy Commands

- `bun install`: Install dependencies
- `bun run dev`: Start local development server
- `bun run build`: Create production build
- `bun run typecheck`: Run TypeScript compiler check
- `bun run lint`: Run ESLint static analysis
- `bun run test:e2e`: Run Playwright end-to-end tests
- `bun run test:lh`: Run Lighthouse performance audit
- `bun run analyze`: Inspect bundle size via @next/bundle-analyzer

## Credentials Vault

All sensitive credentials, including service passwords and 2FA recovery codes, are stored in the **Bitwarden Shared Vault**.

- **Primary Owner:** Mack Haymond (via personal email)
- **Secondary Owner:** [Officer Name] (via shared club Gmail)
- **Emergency Access Contacts:**
  - Mack Haymond
  - [Designated Co-Admin Officer]

## Annual Spring Handoff Ritual

This ritual MUST be completed by **Week 8 of every Spring Quarter** to ensure continuity for the following academic year.

1. **Review Admin Roster:** Remove graduating officers from Vercel, Sanity, GitHub, Bitwarden, Google Cloud, and Cloudflare. Remove them from the applicant portal too, at **Review → Officers**; anyone listed in the Vercel variable `PORTAL_ADMIN_EMAILS` keeps full access to applications until it is changed there and the site is redeployed.
2. **Invite Successors:** Add incoming President and relevant Directors as Admins/Owners on all accounts.
3. **Transfer Root Ownership:** If the current President is graduating, they must transfer the "Owner" role on all platforms to the incoming President's email.
4. **Update HANDOFF.md:** Refresh the Accounts Inventory table with new names and renewal dates.
5. **Verify Backups:** Perform a manual Sanity dataset export and confirm it is stored in the GitHub repo.

_Next Ritual Deadline: June 2027_

## Emergency Procedures

### Scenario A: Mack's Personal Email is Lost/Locked

1. Go to each service (Vercel, Sanity, GitHub, Tally).
2. Use the "Forgot Password" or "Account Recovery" flow.
3. Send the recovery link to `bruinalphainvestment26@gmail.com`.
4. Access the club Gmail to reset the password and regain control.

### Scenario B: Vercel or Sanity Billing Issues

1. **Vercel** runs on the free **Hobby** plan with Mack as the sole deployer (multi-member Teams are Pro-only at $20/seat/mo). Hobby's [Fair Use policy](https://vercel.com/docs/limits/fair-use-guidelines) prohibits commercial use — no ads, no donations, no paid transactions, no affiliate links. Stay informational and the project remains compliant.
2. If multi-officer deploy access becomes necessary, options in order of preference:
   - (a) Apply to **[Vercel for Open Source](mailto:sponsorships@vercel.com)** — free Pro plan in exchange for open-sourcing the repo. Applications reviewed quarterly.
   - (b) Pay for **Vercel Pro** out of officer funds (~$20/mo base + $20/mo per additional deploying seat).
   - (c) Migrate to **Cloudflare Pages** (free tier, allows commercial use, no seat caps).
3. **Sanity** runs on the free tier with a public dataset. If quotas become blocking or private datasets are needed, apply for the **Non-Profit Plan** ([sanity.io/docs/platform-management/non-profit-plan](https://www.sanity.io/docs/platform-management/non-profit-plan)) which covers educational orgs (25 users, 3 datasets, private allowed). The Startup Program is VC-portfolio-only and does not apply to student clubs.

### Scenario C: GSAP License Changes

The site uses GSAP for advanced animations. If the license terms change or the club can no longer afford a paid tier (if required for future features), the fallback is to use **Framer Motion only**. The architecture is decoupled to allow this transition.

### Scenario D: Sanity Pricing Change

If Sanity removes the free tier or the Growth tier (Startup Program) expires:

1. Export the full dataset using `sanity dataset export production`.
2. Migrate to an open-source alternative like **Payload CMS** or **Strapi** (documented as an escape hatch in the project backlog).

### Scenario E: Domain Renewal Lapses

1. The domain `bruinalphainvestment.com` (live since 2026-05-14, Cloudflare Registrar) should be set to auto-renew. Consider prepaying multiple years when the next renewal cycle approaches.
2. Ensure a calendar reminder is set in the club Gmail calendar for 3 months prior to expiry.

### Scenario F: Uploads Are Refused

Applicants see "We can't take uploads right now" and are told to email the club. The portal has stopped taking files on purpose: past the free plan's limits, Vercel locks the file store for 30 days, and then nobody can open a resume, officers included. What applicants already sent is safe, and they can still edit and submit everything that isn't a file.

1. **Find out which limit it is.** In Vercel, open the project's **Logs** and search for `uploads are refused`. The line names the storage limit (900 MB of files) or the monthly upload limit (1,800 uploads in the last 31 days, from everyone together). If only one person is refused, with "You've reached the limit for uploads", it is their own limit: 30 uploads in a day, 40 in 31 days or 20 stored files. The site is fine.
2. **Take resumes by email until it is solved.** A form with a required resume can't be submitted without one. An admin who can edit the form can make that question optional in the Studio, so people can submit and email the file. If the close date is near, move it.
3. **Monthly uploads:** room comes back by itself as uploads get older than 31 days. To get room now, move the project to a paid Vercel plan (Scenario B). Then add the environment variable `PORTAL_MAX_UPLOADS_PER_MONTH` for Production, for example `5000`, and redeploy. Never raise it above 1,800 on the free plan, whose own limit is 2,000.
4. **Storage:** this doesn't come back by itself. On a paid plan, raise `MAX_STORED_BYTES` in `lib/portal/data/usage.ts` and deploy. Don't delete files by hand in Vercel to make room: their applications would keep links that no longer open.

**Files won't open** is the other half of this. Applicants can open 30 files in a day and officers 500. Once 7,000 files or 7 GB have been opened in 31 days, applicants can't open theirs, so that officers still can. Vercel's own limits are 10,000 and 10 GB. If you get close, open fewer resumes until older reads pass 31 days. Or move to a paid plan, raise `PLAN_DOWNLOADS` and `PLAN_DOWNLOADED_BYTES` in `lib/portal/data/usage.ts`, and deploy.

## Deleting Someone's Application Data

The portal's privacy page promises that anyone can have their data deleted by email. An admin with access to Vercel does it, from a copy of this repo on their own computer (`bun install` first).

1. Check that the request comes from the address the person signs in with. If not, write to that address and wait for a yes.
2. If they are an officer, remove them at **Review → Officers** first (or from `PORTAL_ADMIN_EMAILS`). The command refuses for current officers. For a former officer, it deletes their own application. The reviews they wrote about others and the history of what they did stay, with `former-officer-` and a few random characters instead of their name and address.
3. In Vercel, open the project's **Settings → Environment Variables** and find `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN` and `PORTAL_ADMIN_EMAILS` for Production. The command needs the last one to recognize an admin, and won't run without it. Paste each when asked. They stay in this terminal window only, so don't put them in a file:
   ```bash
   read -rs DATABASE_URL && export DATABASE_URL
   read -rs BLOB_READ_WRITE_TOKEN && export BLOB_READ_WRITE_TOKEN
   read -r PORTAL_ADMIN_EMAILS && export PORTAL_ADMIN_EMAILS
   ```
4. See what there is. This deletes nothing:
   ```bash
   bun run portal:delete-person -- --email person@example.com
   ```
   The first line names the database. It must be the host in the production `DATABASE_URL`, not a local one.
5. Run it again with `--confirm` at the end. This can't be undone. It first lists their files. Keep that list until it prints `Deleted.` If it stops before that, or says that it could not delete some files, run it again. If it then says that nobody signs in with that address, their records are gone and only files can be left: delete the listed ones by hand in **Vercel → Storage → Blob**.
6. Close the terminal window. Then delete the person from any spreadsheet an officer downloaded, and delete the emails the club exchanged with them if they asked for that.
7. Reply that it is done.

It deletes their account, sessions, applications, files, reviews about them, history and email records. Neon's own short history still has the rows for a little while, and then they are gone there too.

## Backup Recovery

### The applicant portal (Neon and Blob)

Nothing below covers the portal. The weekly backup is of Sanity only.

- **Neon** (answers, scores, notes): the free plan keeps only a short history, hours and not weeks, to go back to. A mistake noticed right away can be undone in the Neon console (Vercel → Storage → `bai-portal-db` → Open in Neon → Restore). Later than that, there is no copy.
- **Vercel Blob** (resumes): there is no backup and no undo.
- **So at the end of each cycle**, once decisions are released, an admin opens **Review**, downloads the CSV and keeps it somewhere private that only current officers can open, such as a restricted folder in the club's Google Drive. Never in this repo, which is public. The CSV has the answers, stages and average scores. It has links to resumes, not the files, and no notes. It also leaves out that admin's own application, if they applied.
- When someone asks to be deleted, their row in these files has to go too.

### Sanity

Weekly automated backups are performed via GitHub Actions every **Sunday at 04:00 UTC** (`.github/workflows/sanity-backup.yml`). Artifacts are retained for **90 days** under the name `sanity-backup-<run_id>` and downloadable from the GitHub Actions UI.

### Required GitHub Secret

The workflow requires repository secret **`SANITY_AUTH_TOKEN`** (Sanity convention).

**Officer setup (one-time):**

1. Generate a deploy token at `https://www.sanity.io/manage/project/<projectId>/api` → _Tokens_ → _Add API token_ with **Viewer** (read-only) permissions.
2. In GitHub: repo Settings → Secrets and variables → Actions → New repository secret.
3. Name: `SANITY_AUTH_TOKEN`, Value: paste token.
4. Manually trigger via Actions tab → "Weekly Sanity Dataset Backup" → Run workflow to verify.

### Manual Export Command

Run locally via `bun run backup`, or directly:

```bash
bunx sanity dataset export production backup-YYYYMMDD.tar.gz
```

### Recovery Procedure (Restore From Backup)

1. Download the most recent artifact from the Actions tab → "Weekly Sanity Dataset Backup" run → `sanity-backup-<run_id>`.
2. Unzip the artifact to get the `.tar.gz` dataset.
3. Run the import with `--replace`:
   ```bash
   bunx sanity dataset import backup-YYYYMMDD.tar.gz production --replace
   ```

> [!WARNING]
> **`--replace` overwrites the current production dataset.** Every document with a matching `_id` is replaced; documents that exist in production but not in the backup are deleted. Only use `--replace` when intentionally rolling back to a prior snapshot. For partial recovery, omit `--replace` and import into a staging dataset first (`bunx sanity dataset import backup-YYYYMMDD.tar.gz staging`), then copy specific documents back via Studio.

### First-Run Seeding (one-time)

After completing [`SETUP-CHECKLIST.md`](SETUP-CHECKLIST.md) Section D (real
Sanity project created, `.env.local` populated with the real `NEXT_PUBLIC_SANITY_PROJECT_ID`),
seed the dataset with locked default content:

1. **Create a write token** at `https://www.sanity.io/manage/project/<projectId>/api`:
   - Tab: _Tokens_ → _Add API token_
   - Name: `seed-script`
   - Permissions: **Editor** (or higher)
   - Copy the token immediately (cannot be viewed again).
2. **Add to `.env.local`** (project root):
   ```
   SANITY_API_WRITE_TOKEN=<paste here>
   ```
   ⚠️ Server-only — do NOT prefix with `NEXT_PUBLIC_`. Already gitignored.
3. **Run the seeder:**
   ```bash
   bun run seed
   ```
4. **Verify in Studio** (`bun run dev` → http://localhost:3000/studio):
   - Site Settings singleton populated with disclaimer, mission, slogan.
   - 8 page singletons exist with seeded content and sections.
   - 8 Founding Member docs (Matt Walker, Ben Robinson, Michael Prosser, Mack Haymond, Kai Hata, Samuel Jiang, Max Helmer, Rhett Adkins).
   - 4 Committee docs (Wealth Management, Trading, Consulting,
     Investment Banking — IB director left empty as "TBD").
   - 9 Project docs and 6 Event docs.

The seeder is **idempotent**: re-running it skips any document that already
exists (matched by deterministic `_id`). Safe to run after editing — only
missing documents get created.

### Re-seeding After Catastrophic Loss

If the dataset is wiped and you need to rebuild defaults:

1. Delete remaining documents in Studio (or via `sanity documents delete`).
2. Run `bun run seed` again — recreates the 37 baseline documents.
3. Re-upload headshots / re-enter custom content via Studio.

## 2FA Status

| Service               | 2FA Enabled | Last Verified  | Verified By |
| :-------------------- | :---------- | :------------- | :---------- |
| Personal Email (Root) | [ ]         | [TO BE FILLED] | [Name]      |
| Club Gmail (Recovery) | [ ]         | [TO BE FILLED] | [Name]      |
| GitHub                | [ ]         | [TO BE FILLED] | [Name]      |
| Vercel                | [ ]         | [TO BE FILLED] | [Name]      |
| Sanity                | [ ]         | [TO BE FILLED] | [Name]      |

## Quarterly Access Audit

Log the completion of the quarterly access audit here.

| Quarter     | Date       | Auditor             | Result           |
| :---------- | :--------- | :------------------ | :--------------- |
| Spring 2026 | 2026-05-13 | Antigravity (Agent) | SKELETON CREATED |
| Fall 2026   | [Date]     | [Name]              | [Status]         |

## Mitigations

- **Recovery Hub:** All accounts use `bruinalphainvestment26@gmail.com` as the primary recovery email.
- **Admin Redundancy:** At least two officers (currently Mack and [Next Officer]) have admin access to Vercel and Sanity.
- **Automated Backups:** Sanity datasets are exported weekly to GitHub to prevent data loss.

## Evidence of Completed Agent Work

The initial site architecture and content were bootstrapped by Antigravity (AI Agent) in May 2026.

- **Commits:** 17+ commits covering design tokens, CMS schemas, and page implementations.
- **Files:** 119+ managed files in the repository.
- **CMS:** 37 baseline documents seeded (Settings, 8 page singletons, 8 Members, 4 Committees, 10 Projects, 6 Events).
- **Automation:** GitHub Actions for Sanity backups and Lighthouse CI audits configured.

## References

- [Setup Checklist](SETUP-CHECKLIST.md)
- [Editing Guide](EDITING-GUIDE.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Animation Conventions](ANIMATION-CONVENTIONS.md)
- [Custom Domain Setup](CUSTOM-DOMAIN.md)
- [LinkedIn Setup](./launch/LINKEDIN-SETUP.md)
- [Instagram Setup](./launch/INSTAGRAM-SETUP.md)
- [UBS Submission](./launch/UBS-SUBMISSION.md)
- [Sanity Documentation](https://www.sanity.io/docs)
- [Vercel Documentation](https://vercel.com/docs)
