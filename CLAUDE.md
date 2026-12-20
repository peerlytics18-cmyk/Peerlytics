# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install && (cd backend && npm install)   # separate packages: root (frontend), backend/ and collab/
npm run dev            # Vite dev server on :3000, proxies /api to :5000
npm run dev:server     # Express API on :5000 (or: cd backend && npm run dev for --watch)
npm run lint           # ESLint checks for the frontend
npm test               # node:test: src/, test/firebase-hosting and the push guard (no Jest/Vitest)
npm run test:rules     # Firestore rules tests in the local emulator
npm run test:stores    # class, module and admin stores in the emulator (also test:auth, test:deadlines, test:billing)
cd backend && npm test # backend node:test suite
cd backend && npm run lint
node --test src/utils/scoring.test.js                                  # one file
node --test --test-name-pattern="high AI alone" src/utils/scoring.test.js   # one test
npm run build          # vite build -> dist/
firebase deploy --only firestore:rules,firestore:indexes   # see docs/firebase-setup.md section 7
```

CI (`.github/workflows/ci.yml`) runs frontend, backend and collab lint/tests, builds the frontend, and runs the emulator tests. `.github/workflows/deploy.yml` deploys every commit on `main` whose CI passed: rules and indexes, the API on Render (`render.yaml`, through a deploy hook) and the website on Firebase Hosting (`docs/firebase-setup.md` section 7). There are no Docker or server files (the old ones are in the tag `v1.1.1`). Its job names are required status checks used by `scripts/setup-github.sh`, so renaming a job breaks branch protection. `.github/workflows/jira-check.yml` checks the required PEER key prefix without connecting to Jira or requiring Jira credentials.

Config: a single `.env` at the repo root serves both packages. Vite reads `VITE_*` (Firebase web config, `VITE_API_URL`); `backend/server.js` explicitly loads `../.env` for `HF_API_KEY`, `VWT_API_KEY`, `PORT`, `CORS_ORIGIN`, `FIREBASE_SERVICE_ACCOUNT`, `SMTP_*`. `.env.example` lists every name.

## Architecture (current code)

**Frontend shell.** `src/App.jsx` has the public pages (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/join/:code`, `/register-institution`, `/privacy`, `/about`) and `/dashboard`. Everything after login lives in one large component, `src/components/peerlytics-app.jsx`, which switches between tabs and lazy-loads the heavy panels (`WorkspacePanel`, `WorkspaceDrive`, `AnalyticsPanel`, `ReportsPanel`, `AdminPanel`, ...). `FirebaseGate` shows a setup screen when the `VITE_FIREBASE_*` vars are missing; `AuthContext` loads the user's Firestore profile and exposes `isLecturer` / `isStudent` / `isAdmin` from `users/{uid}.role`.

**Data access.** All Firestore reads and writes go through `src/firebase/firestoreService.js` (initialised lazily in `src/firebase/config.js`). Components should call its functions rather than the Firestore SDK directly. The workspace/group collection is `groups/{groupId}`, with subcollections `folders`, `files`, `versions`, `activity`, `pasteEvents`, `grades`, `notifications`, `presence`. Top-level: `users`, `documents` (bodies), `reports`, `submissions`, `analytics/{groupId}/members`. Access control, including "lecturers see a workspace only after a submission" (`submittedToLecturers`), is enforced in `firestore.rules`, so data-model changes usually need a rules change too.

**Submission flow.** `WorkspacePanel.jsx` owns the editor session: the editor (`WorkspaceEditor.jsx`), paste classification (`utils/pasteDetection.js`) and reminders before the deadline. Submitting saves the text and calls `POST /api/groups/{id}/submission` with only the file or folder id. `backend/src/submissions/store.js` decides (a member, before the deadline, once per group, only in a workspace with a `collegeId`), and `write.js` freezes the file's live documents, reads the work from them (`liveContent.js`, `src/collab/yjsHtml.js`; the saved copy only for files without live editing), analyses it (`analyze.js`, `docs/analysis.md`) and writes the report, the submissions and the lecturers' unlock. The deadline job uses the same `write.js`. Clients can't write any of these (`firestore.rules`). Without a running plan, or when its monthly AI checks or yearly student places are used up (`backend/src/billing/usage.js` takes them in a transaction before any paid call), the work still goes through with no paid call. A student can pay to check one document's writing and AI (`backend/src/billing/singleChecks.js`, `groups/{id}.paidChecks.{fileId}`); that check never hands in, and handing in never uses it. The `ai_checks_available` flag is off by default: then no AI runs or is sold, and the app says so. The suggested grade is worked out in the browser with `utils/behaviorGrade.js`.

**Graceful degradation is deliberate.** Every provider returns `{ available:false, reason }` instead of throwing, and `write.js` falls back to an "AI evaluation unavailable" report. A submission must never fail because analysis failed. Keep this contract when touching analysis code.

**Grading.** `utils/behaviorGrade.js` is the single source of the grade (0-10 writing base minus time/edit/paste/AI penalties; AI is a weak signal, max -4). PEER-43: when the student has group tasks, the base is `(1 - w) × writing + w × tasks` (w = `groups/{id}.rubric.tasks`, copied from the assignment, else 0.25), and the penalties come off after the blend. `utils/scoring.js` only keeps roster helpers (effort score, ranks, badges, free-rider detection) used by the dashboard and analytics; do not add a second grading path there.

**Backend.** `backend/server.js` is a small Express app: `/api/health`, the routers in `backend/src/*/routes.js`, per-user limits on joining and submitting (`auth/limitPerUser.js`), an optional node-cron deadline-reminder emailer (`services/reminderService.js`, Firebase Admin + SMTP) that stays dormant without credentials, and live editing at `/collab` (`src/collab/attach.js` runs `collab/src` on the same server; off without Admin credentials or with `COLLAB_ENABLED=false`). Every `/api` route except `/api/health` needs a Firebase ID token and a role. `server.js` loads `backend/app.js`.

**API client.** Backend calls go through `src/api/` (`index.js` wires `client.js` to Firebase Auth), which sends `Authorization: Bearer <ID token>` on everything except `/api/health` and throws `ApiError { status, code, retryAfter }`. `src/services/api.js` only re-exports it. Student HTML is rendered only through `utils/sanitizeHtml.js` (DOMPurify).

**Accounts.** Nobody chooses a role. `AccountSetup.jsx` calls `POST /api/auth/setup` once the email is verified, and `backend/src/auth/accountSetup.js` decides: lecturer if a college admin invited that exact address (`lecturerInvites/{email}`), otherwise student. An institution registers through `/register-institution` (`backend/src/billing/registrations.js`): a super admin's approval makes it and turns the asker into its college admin. Workspaces are created only by the backend (`backend/src/workspaces/`), which keeps the free limit (`FREE_WORKSPACES`, `FREE_PEOPLE` in `src/utils/billing.js`); rules refuse a client create.

**Admin screens.** College admins and super admins never mount the student/lecturer dashboard: the default export of `peerlytics-app.jsx` sends them to `src/admin/AdminApp.jsx` → `AdminShell.jsx` (own sidebar and home per role, styles scoped under `.pl-admin` in `src/admin/admin.css`). Billing, plans, colleges, seats and the audit log are Firestore collections that clients only read; every change goes through `backend/src/billing/routes.js` (`requireRole`), which writes an `auditLog` entry in the same batch. Payments are checked by journal number and the app paid with (the apps are listed in Payment settings); there are no screenshots or QR images, and the app does not use Firebase Storage. PEER-36: the super admin's home is an overview; Users and the Audit log filter and export CSV; institutions can be edited and removed. College admins also see their classes (with student counts) and their own activity log, read through `/api/college/*` from audit entries tagged with `collegeIds`. `billingApi` and `collegeApi` (`src/api/index.js`) only expose the names in `BILLING_API_METHODS` / `COLLEGE_API_METHODS` in `endpoints.js`; a test checks every call in `src/admin` against them.

**Classes and modules.** Classes (1IT, 4EE) and modules (`courses`) are Firestore collections no client can read: `backend/src/courses/store.js` does the queries, transactions and access checks, `routes.js` the HTTP, `workspaces.js` the live workspace. A student is in one class (`studentClasses/{uid}`), a lecturer in many; students and lecturers join with different codes. An assignment is made with its empty groups (`groups/{id}` workspaces with its deadline) and one student code; students take a place in a group in a transaction, and only the lecturer moves them. An individual assignment (`individual: true`) has no groups: each student's own workspace is made in a transaction when they start, and nobody is moved. Making one needs a running plan and a seat (`backend/src/billing/coverage.js`). The UI is `src/courses/` (the Modules tab); a `/join/<code>` link or the sign-up form stores a pending code for it. PEER-37: lecturers edit and delete modules, announcements, assignments (only before any student starts) and empty groups, and a lecturer's home starts with `LecturerHome.jsx` (classes with student counts, work waiting for review, next deadlines). A super admin can delete a plan nobody ever paid for or held.

**Firestore is the only database.** The model is in `docs/firestore-model.md`. PostgreSQL was removed on purpose, so there is no database server to run; don't add one back. Things that must be unique are documents keyed by the thing taken, created in a transaction. Every deadline is saved with `deadlineAt` (a timestamp) and `locked`, which `firestore.rules`, the deadline job and the live-editing server compare with.

**Editor.** Documents are written in our own ProseMirror editor (PEER-31): `src/editor/` holds the schema, commands, plugins, toolbar and slash menu, and `components/WorkspaceEditor.jsx` puts them on the page. There is no TipTap or BlockNote; don't add them back. The schema keeps TipTap's node and mark names, so old HTML and Yjs fragments still load. Live editing uses y-prosemirror on the same schema. Pictures are inline `data:` URLs within a size budget (no Firebase Storage), and `utils/sanitizeHtml.js` keeps only those. With `doc_tabs_enabled` a document is split into sections (PEER-32): `groups/{g}/files/{f}/sections` (written only by `backend/src/sections`) says who owns each, each section's text is its own live document (`group:<g>:file:<f>:section:<id>`), and `collab/src/server.js` lets only the owner and editors write in it. See `docs/editor.md`.

**Owners, theme and reload (PEER-35).** Files and folders record `ownerId` when made; only the owner renames or deletes them, and only a workspace's owner renames (not an assignment's group) or deletes it. `firestore.rules` enforces this (`ownsOrUnowned`, `keepsOwner`, `renameAllowed`); the UI uses `src/utils/ownership.js`, and autosave never writes `name` or `ownerId`. The light/dark/system choice is `src/hooks/useThemePreference.js`, kept in the browser and in `users/{uid}.theme` (with `language`). The dashboard address keeps `?ws=<id>&file=<id>` so a reload reopens the document (`src/utils/dashboardLocation.js`). PEER-42: it also names the tab and the open module (`?tab=courses&course=<id>`), and every move adds a history entry, so the browser's Back and Forward stay inside the app; a jump from one area to another shows "← Back to …" (`location.state.backTo`). Students and lecturers delete their own account in Settings (`POST /api/account/delete`, a fresh sign-in, `billing/store.js` `deleteOwnAccount`). Who may create, read, update and delete what, and what stays on purpose, is `docs/crud.md`. Admins edit and delete accounts through `backend/src/billing` (`editAccount`, `deleteAccount`, see `docs/auth-contract.md`); a lecturer always has a college. PEER-41: deleting or removing a lecturer who owns classes or modules needs a successor at the same college (`billing/handOver.js`), the Classes screen hands over what earlier deletions left behind, and a module page shows lecturer controls only to its own lecturers (`teaches`, `isOwner`). The admin screens use the dashboard's compact sizes (13px base), and the college admin's Modules screen (`college/Courses.jsx`) lists modules with their class, assignments and groups, never groups as courses.

**Notifications and About (PEER-38).** Only the backend writes notifications, each in the person's own inbox `users/{uid}/notifications` through `backend/src/notifications/notice.js` (kind, who did it, and a link that `src/utils/notificationLinks.js` limits to screens inside the app); `firestore.rules` refuse client creates. Adding someone to a workspace asks the server to tell them (`POST /api/groups/:id/invite-notice`). The bell is `src/notifications/NotificationBell.jsx`, in the dashboard header and the admin header. `/about` (`AboutPage.jsx`) says what the app does and is linked from the login page and the footer.

**Who wrote what (PEER-40).** The collab server records which account wrote with each Yjs client id (`collab/src/authors.js`, `collabAuthors`); at hand-in `src/collab/authorship.js` freezes per text block who wrote it on the report and submissions (`authorship`), and lecturers see it in `src/review/ContributionReview.jsx` ("Who wrote what" on the AI Report). A section's owner is never assumed to be its author. See `docs/editor.md`.

**Polish and gaps (PEER-43).** Group tasks are `groups/{g}/tasks` (`src/utils/tasks.js`, `TasksPanel.jsx`, a tab in `WorkspaceDrive`); `firestore.rules` let only the assignee tick a task, and lecturers read them only after hand-in. The lecturer's "Why this grade?" lists the student's paste events (`src/review/PasteEventList.jsx`). A student leaves their class with `POST /api/classes/:id/leave`. The workspaces page is `WorkspacesScreen.jsx`, grouped by `utils/workspaceSections.js`; deadlines are typed with `courses/DeadlineInput.jsx`. Below 768px the dashboard sidebar is a slide-over opened from the header's menu button (`.pl-sidebar` in `peerlytics-theme.css`). The app pings `/api/health` once on load (`src/api/wake.js`), and `keep-awake.yml` runs when the repo variable `KEEP_API_AWAKE` is true. Web push sits behind `push_enabled`: browsers save tokens in `users/{uid}/fcmTokens` (`src/notifications/push.js`, `public/push-sw.js`, needs `VITE_FIREBASE_VAPID_KEY`), and `backend/src/notifications/push.js` relays new inbox notifications with the Admin SDK.

**Settings and security (PEER-45).** Every role opens the same `src/settings/SettingsPanel.jsx` (Profile, Security, Notifications, Appearance). Boxes that ask or confirm use `src/components/Dialog.jsx` (`ConfirmDialog`). A name changes only through `PATCH /api/account/name`, once every 30 days. Two-step sign-in (TOTP, `src/firebase/twoStep.js`, `useCodePrompt.jsx`) sits behind `mfa_enabled` and needs the setup in `docs/firebase-setup.md`; any password check must pass `askCode`. Five wrong passwords make the browser wait 15 minutes (`utils/tryLimit.js`).

**Page setup (PEER-47).** Fonts, spacing, indents and page breaks are attributes in `src/editor/blockStyle.js`, shared by the schema and the server's `yjsHtml.js` (add a style there, never in one of them alone). Paper, margins, header, footer and page numbers are `files/{f}.pageSetup`, read only through `normalizePageSetup()` in `src/utils/pageSetup.js` and used by the editor, preview, printing and Word. See `docs/editor.md`. PEER-48: it also holds APA style, the cover page and contents; `src/editor/finish.js` adds those and the figure numbers to the preview, print and Word. New things in a document must be attributes, existing marks or file-level data, never new node or mark types: y-prosemirror in a tab still running an older version deletes types it doesn't know. PEER-49: citations, footnotes and equations are `link` marks to `#cite-`, `#fn-` and `#eq-` addresses (`src/utils/citations.js`, `src/editor/refs.js`); their sources and notes are `files/{f}.sources` and `.notes`, read only through `normalizeRefs()`, and the used ones are frozen as `references` at hand-in. PEER-50: student comments are `files/{f}/comments` (written by `backend/src/comments`, never readable by lecturers), section versions are `files/{f}/snapshots` (`src/versions/`; restored text is credited to nobody through `announceRestored`), and an assignment's `wordGoal` range is copied to each group.

**Pilot testing (PEER-52).** A pilot is an ordinary institution with `colleges/{id}.pilot` and a free plan (`source: 'pilot'`, not counted as a customer in Reports). `backend/src/billing/pilots.js` starts it, lets its admin invite students (`lecturerInvites` now has a `role`), and removes it with everything under it, including the accounts made since it started. A new collection that holds an institution's or a workspace's data must be added to `wipeGroup`, `wipeClass` or `removePilot` there.

**Security (PEER-53).** `users/{uid}` is read only by its owner and super admins; members find someone to add with `POST /api/groups/:id/find-person` (uid and name only). The website sends a Content Security Policy built by `src/utils/csp.js` (copied into `firebase.json`; `npm run test:csp` runs the built site under it on the emulators); a new outside address must be added there. `.github/workflows/backup.yml` makes a nightly encrypted backup (`backend/src/backup`, `docs/backups.md`); a new collection is backed up without changes. The Firestore database has delete protection on.

**Pilot tools (PEER-54).** With `csv_invite_enabled` a pilot's admin adds up to 100 students from a CSV file (`src/admin/studentCsv.js`, `POST /api/college/student-invites/batch`). Everyone has "Send feedback" in the header (`src/feedback/`, `POST /api/feedback`, `backend/src/feedback`); super admins read it on the Feedback screen, and it is deleted with the account or pilot (`deleteFeedback`). The super admin's home has "Send a test email" (`POST /api/billing/test-email`).

**First load and large lists (PEER-56).** Only the sign-in page is in the first download: `App.jsx` lazy-loads the other pages, Firestore is set up in `src/firebase/firestoreDb.js` and `authService.js` imports `firestoreService` on demand (`test/first-load.test.js` guards this). `vite.config.js` puts React and Firebase Auth in their own files so they stay cached between releases. The super admin's Users screen reads accounts 100 at a time (`useUserDirectory.js`; search and institution filters ask the server, CSV export reads all once); Institutions and Grading oversight read only the lecturers and the people they name.

**Citations, comments, grades and backups (PEER-57).** Page setup chooses the reference style (APA 7, Harvard, IEEE; `pageSetup.citeStyle`, see `docs/editor.md`). A lecturer's comments on handed-in text (`groups/{g}/feedback`) also show on the student's AI Report (`src/feedback/LecturerComments.jsx`), and saving one asks the server to tell the group (`POST /api/groups/:id/feedback-notice`, one notification per document). A module's Grades tab downloads a CSV for lecturers (`src/courses/gradeExport.js`); `readGrades` gives lecturers the group, hand-in, suggested grade and override, students only their own grade. `.github/workflows/backup-check.yml` restores a fresh copy of the live data into the emulators each month and compares it (`backend/src/backup/verify.js`, `docs/backups.md`).

**Tour and My progress (PEER-58).** With `tour_enabled`, each role gets a short, skippable tour the first time it signs in (`src/tour/`): seen is `users/{uid}.toursSeen.<role>` (`markTourSeen`, the person's own profile) and this browser's storage, and Settings → Appearance shows it again. The screenshot suite keeps the flag off; `npm run test:tour` runs the tour on its own server. Students have **My progress** (`src/progress/`, tab `progress`): their writing time, edits, pastes (counted on the server with `getCountFromServer`, never downloaded), tasks, hand-ins and grades in every workspace, read once by `getMyProgress`.

**First-time demo (PEER-64).** Under `tour_enabled`, students and lecturers whose Firebase Auth account was made on or after `ONBOARDING_SINCE` (`src/onboarding/onboarding.js`, from `createdAtMs` in `buildSessionUser`) get an animated welcome (`WelcomeIntro.jsx`), a spotlight tour that dims the screen around real controls marked `data-tour` with "try it" steps (`SpotlightTour.jsx`), a getting-started list on Workspaces ticked from their own data (`GettingStarted.jsx`). Progress is `users/{uid}.onboarding` (`markOnboarding`) and this browser. Older accounts see it only from Settings; college and super admins keep `FirstTour`. A new spotlight step needs a `data-tour` name on its control. Animations stop under `prefers-reduced-motion`. PEER-69: every card has a small looping animation (`DemoClip.jsx`, `demoClips.css`, decorative), the main tour ends on a "You're all set" card, and the editor walkthrough (`EDITOR_TOUR`, run by the same `SpotlightTour` with `steps`) points at every tool in the document screen: `data-tour` names `doc-*` in `WorkspacePanel`/`SectionTabBar`/`WorkspaceEditor` and `tb-*` in `EditorToolbar` (`Btn tour=`). Optional steps whose control is not on screen are left out (`pickSteps`). Students are offered it once when they first open a document (`EditorTourInvite.jsx`, kept as `onboarding.editorTipsSeen`); the **Editor tour** button starts it any time. A new editor tool should get a `data-tour` name and a step. PEER-68: the document's **Download** menu (`src/editor/DownloadMenu.jsx`, `exportDocument.js`, behind `docx_export_enabled`) offers Word, PDF and Print for the whole merged document.

**Releasing grades (PEER-59).** Handing in sets `groups/{id}.gradesReleased = false`; students read their grade and overrides only once the lecturer presses "Release grades" (`backend/src/grades`, `POST /api/groups/:id/release-grades` or per assignment), which tells each student. `firestore.rules` (`gradesReleased`) and `readGrades` both check it; groups without the field stay visible. A grade can carry a note per rubric part (`partNotes`, `src/grading/grading.js`), the Grading page can hide names until a grade is saved (this browser only; the document still shows authors), and a module's Assignments tab shows each assignment's progress in counts (`GET /api/assignments/:id/overview`, `src/courses/AssignmentOverview.jsx`).

**Anonymous marking (PEER-65).** An assignment's `anonymousMarking` (on unless the lecturer turns it off, on the new-assignment form or under the assignment) is copied to its groups. While a group is handed in and not released (`isAnonymous` in `src/utils/anonymous.js`), lecturers see "Student A", "Student B" ... (letters in a scrambled order per group; individual work gets a code from the workspace id) instead of names: `peerlytics-app.jsx` masks the submissions, reports, roster, activity and workspace names it hands to every marking screen, and the backend masks `readGrades`, the assignment overview and the hand-in notice. Releasing the grades brings the names back. It keeps marking fair, not secret: some stored records the browser reads still hold names, the live workspace (versions, comments) shows names, and the module's group lists say who is in which group. Any new lecturer screen that shows a student's name must take it through the same masking.

**Shortcuts, reminders and your data (PEER-60).** Ctrl + / (or the toolbar's keyboard button) lists the editor's shortcuts (`src/editor/shortcuts.js`; a test checks each is bound in `buildKeymap`). Every hour the server reminds students who have no writing time or edits three days before a deadline, and tells the group's lecturers how many (`backend/src/jobs/nudges`, one notification per deadline, `{ view: 'course' }` links). Settings has "Download my data" (`GET /api/account/export`, `backend/src/account/export.js`: only your own records, grades once released) and "Sign out on all devices" (`POST /api/account/sign-out-everywhere`, `revokeRefreshTokens`).

**Weekly email and accessibility (PEER-61).** On Mondays from 08:00 (`DEADLINE_TIMEZONE`, or `DIGEST_CRON`; PEER-62 retries every hour until midnight and once on a Monday wake-up) each lecturer gets one email (`backend/src/jobs/digest`, `digestsSent/{uid}_{monday}` keeps it to one): hand-ins last week, students waiting for a grade, groups graded but not released, and the week's deadlines. Off without SMTP or Admin credentials, when there is nothing to say, or with `users/{uid}.weeklyDigest = false` (Settings → Notifications). The API must be awake then (Render's free plan sleeps; see `KEEP_API_AWAKE`). `e2e/visual/a11y.spec.js` runs axe-core (WCAG 2.1 A and AA) over the main screens of every role in the screenshot suite and fails on serious or critical findings; small text uses `#13795F` (or `text-brand-700`) rather than `#1D9E75` on light backgrounds, and avatar colours keep white initials at 4.5:1. Document sections are a button group with `aria-current`, not a tablist.

**Email (PEER-63).** Every email goes through `backend/src/billing/mailer.js` `createMailer()`: Brevo's HTTPS API when `BREVO_API_KEY` is set (Render's free plan blocks SMTP ports, so SMTP times out there), otherwise SMTP (`SMTP_USER`/`SMTP_PASS`). The sender is `SMTP_FROM` and must be verified in Brevo. Tests stub Brevo with `fetchImpl`.

**Email design (PEER-66).** Every email is built by `backend/src/email/templates.js` on one layout (`layout.js`: tables and inline styles in the logo's greens, `public/email-logo.png`, escaped text, http(s) links only) and sent with `mailer.send(to, subject, text, html)`: the test email, invitations, registration approved/refused, deadline reminders and the weekly email. Buttons and the logo use `APP_URL` (else the first `CORS_ORIGIN`). The sender is `SMTP_FROM` with `EMAIL_FROM_NAME` as its name. Password reset and verify-email are sent by Firebase Auth: `backend/scripts/email-templates.js` writes matching HTML for its template editor and previews of every email to `docs/email/`. See `docs/email.md`.

**Deployment.** Merging into `main` deploys (`deploy.yml`): the website to Firebase Hosting and the API to Render's free plan, started from the repo root because the backend imports `src/utils`. `/api/health` names the running commit, which the workflow waits for. Setup is in `docs/firebase-setup.md` section 7.

**Not part of the app.** `scripts/` holds only `setup-github.sh` and `github-setup.md`. `docs/report-evidence.md` is a record for the course report; don't update it.

## Peerlytics rules

The rules below describe the target system for the team project. Parts of it (for example offline editing and CSV invites) do not exist in the code yet.

Peerlytics is a working prototype: students co-write in the Peerlytics editor (ProseMirror),
the app tracks each student's typing, edits and pastes, and on submission
the backend analyses the work (OpenAI for AI likelihood, writing quality,
difficulty and feedback, with Hugging Face + Virtual Writing Tutor as a
backup chosen by the ai_provider flag; paste events for copy-paste) and
suggests a per-student grade the lecturer can override.

Structure
- Repo root: frontend (React + Vite + Tailwind, ProseMirror, Recharts)
- backend/: Node + Express API (courses, analysis, grading, reports)
- collab/: Hocuspocus + Yjs server for real-time co-editing
- docs/: how things work, setup and deployment
- Firebase: Auth, Firestore (documents, presence, notifications),
  firestore.rules, Hosting, Remote Config (feature flags)
- Firestore is the only database: colleges, courses, assignments, groups,
  submissions, reports, grades, overrides, usage, auditLog
  (docs/firestore-model.md)

Decisions
- Roles: superAdmin, collegeAdmin, lecturer, student (Firebase custom
  claims, checked by the backend on every request except /health).
- College -> course -> assignment -> group workspace. Students join a
  course with a join code or an invite. Workspace = project = group.
- A course opens as a small site with tabs: Overview (announcements),
  Assignments, Groups, Members, Grades.
- Documents have Google Docs-style sections and sub-sections (tabs). Each
  section is its own Yjs document with an owner kept in Firestore; only its
  owner and editors may write in it, and the collab server enforces that.
- Lecturers see a workspace only after submission.
- Analysis results, overrides and the audit log are write-once (firestore.rules
  deny update and delete); lecturer overrides are stored separately with who/when/why.
- Grade = Time, Edits, Writing, Tasks with weights set per assignment
  (rubric; default 0.25 each), 0-10; Tasks = share of the student's
  group tasks done by the deadline;
  then per-author deductions; the lecturer's override is final.
- Penalties go only to the student responsible, never the whole group.
- AI detection is "a signal, not proof" and the UI must say so.
- Every advanced feature (Yjs, offline, push, CSV invite, .docx,
  licensing, document tabs) sits behind a feature flag.

Hard rules
- No mock, sample or seed data in the app; no default workspaces.
- Never record keystroke contents; only time, counts, paste events and
  version history, as described in docs/privacy-notice.md.
- Never commit secrets; config comes from environment variables;
  keep .env.example up to date.
- Validate request bodies with Zod and external API results and
  tracking events with JSON Schema (Ajv).
- Every change has tests; tests stub Hugging Face, Virtual Writing
  Tutor, OpenAI, email and push; integration tests use the Firebase emulators.
- Stay inside the folders the task names.
- Branch feature/PEER-<n>-<name> from develop; commits start PEER-<n>.
- Propose a short plan and wait for approval before coding; run lint
  and tests afterwards and report the results.
