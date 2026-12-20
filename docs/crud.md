# Who can create, read, update and delete what

Read from the code on 14 December 2026 (PEER-42), not from the plan. There are two sources:
- the backend routes in `backend/src/*/routes.js`, where every route except `/api/health` checks the token and the role;
- `firestore.rules`, for what the browser writes itself.

When a record says "backend only", the rules refuse every client write, and the route named is the only way to change it.

**Letters:**
- **C** create, **R** read, **U** update, **D** delete.
- "own" means it is limited to the person's own records. The conditions are in the route or the rule named.
- "—" means no access.

## Accounts and institutions

| Record | Student | Lecturer | College admin | Super admin |
|---|---|---|---|---|
| Own account (`users/{uid}`, Firebase Auth) | C (sign-up, `POST /auth/setup`), R, U own name (through the API, once every 30 days), theme and language, **D own** (`POST /account/delete`) | C, R, U own, **D own** (after handing over, see below) | R, U own. Deleted by a super admin | R, U own. Not deletable |
| Other people's accounts | Find by email to add to a workspace (`POST /groups/:id/find-person`, name only; PEER-53) | Same | U and D lecturers of their college (`/college/lecturers/:id`) | U and D anyone except a super admin (`/billing/users/:id`), set role (`/admin/users/:uid/role`) |
| A pilot test and everything in it (PEER-52) | — | — | C, D its students | C, R, **D with all its accounts and work** (`/billing/pilots`) |
| Lecturer invites | — | — | C, R, resend, D (`/college/invites`) | R |
| Institution request | C own (`POST /college-requests`), R own | — | — | R, approve or reject |
| College | — | — | R own | C, R, U, remove (`/billing/colleges`) |
| Plans | — | — | — | C, R, U, archive; D only a plan no subscription was sold on |
| Subscriptions, invoices, usage (PEER-73) | — | — | R own | C subscriptions (each issues an invoice), renew, top up, add seats, suspend, resume, cancel; record payment or void an invoice; R usage |
| AI prices, spending and usage records (PEER-74) | — | R own words (`/lecturer/ai-words`) | — | U prices, rate and limit; record the providers' bills; adjust a pool's words; R everything |
| Audit log | — | — | R own college | R |

## Teaching

| Record | Student | Lecturer | College admin | Super admin |
|---|---|---|---|---|
| Class | Join with a code (`POST /join`), R own, leave (`POST /classes/:id/leave`, PEER-43) | C, R, U, D own (`/classes`); remove a student (`DELETE /classes/:id/members/:uid`) | R (`/college/classes`), hand over orphaned ones | — |
| Module (`courses`) | R in own class | C, R, U, D own (`/courses`) | R (`/college/courses`) | — |
| Announcement | R | C, U, D in own module | — | — |
| Assignment | R; take a group place (`POST /assignments/:id/join`) | C, U, D (D only before any student starts); move a student | — | — |
| Assignment group | R | C, D (empty groups only) | R counts | — |

## Workspaces and writing

| Record | Student | Lecturer | College admin | Super admin |
|---|---|---|---|---|
| Workspace (`groups/{id}`) | C (`POST /workspaces`, free limit), R, U as member (rename only if owner), D own before the deadline, not an assignment's group | C own, R after hand-in, U as member | — | R |
| Folders, files, document bodies | C, R, U as member while unlocked; rename and D only own | R after hand-in | — | — |
| Sections (`files/{f}/sections`) | C, U, D through `/groups/:g/files/:f/sections` | init | — | — |
| Comments (`files/{f}/comments`, PEER-50) | C, R as member, U and D own, solve any, through `/groups/:g/files/:f/comments` until the document closes | — (never) | — | — |
| Section versions (`files/{f}/snapshots`, PEER-50) | C, R as member; never U or D | R after hand-in | — | — |
| Versions, paste events | C as member; never U or D | R after hand-in | — | — |
| Notifications (inbox) | R, mark read, D own; never C | same | same | same |
| Hand-in (`submissions`, `reports`, `analysisResults`) | C only through `POST /groups/:id/submission`; R own | R; U status and reviewed time; D a submission | — | R reports |
| Grades | R own, once released (PEER-59) | C, U, D after hand-in; release through `POST /groups/:id/release-grades` or `/assignments/:id/release-grades` | — | R |
| Overrides | R own, once released | C after hand-in; never U or D | — | R |
| Feedback | R | C, U, D own after hand-in | — | — |
| Tasks (`groups/{g}/tasks`, PEER-43) | C, R, U as member until the deadline; tick only own tasks (server time); D own open tasks | R after hand-in | — | — |
| Push tokens (`users/{uid}/fcmTokens`, PEER-43) | C, R, D own | C, R, D own | C, R, D own | C, R, D own |
| Feedback (`feedback`, PEER-54) | C (`POST /feedback`) | C | C | C, R, U status (`PATCH /billing/feedback/:id`). Deleted with the account or the pilot |

## Deleting your own account (PEER-42)

- **Who.** Only students and lecturers can delete their own account. They do it in Profile settings → "Delete my account".
- **What the server asks for.**
  - The word `DELETE` (`{ "confirm": "DELETE" }`).
  - A sign-in from the last five minutes (`auth_time`), otherwise `401 RECENT_SIGN_IN_REQUIRED`. The app asks for the password again, or opens Google sign-in, before it calls the route.
- **Admins.** College admins and super admins get `403 ADMIN_SELF_DELETE`, because the institution or the app would be left without anyone in charge. Another admin deletes them.
- **Lecturers who still own something.** A lecturer who still owns a class or module, or is its only lecturer, gets `409 HAND_OVER_REQUIRED`. Their college admin chooses who takes it over (PEER-41), and then the lecturer can delete the account.
- **What is removed.**
  - The Firebase Auth account, `users/{uid}` and the inbox.
  - The seat and any open invite.
  - The class place, and `studentCount` goes down by one.
  - Membership of workspaces that are not an assignment's group.
- **The audit log** keeps a line saying they deleted their account.

## Never deletable, on purpose

These records outlive the person who made them, because others depend on them.

| Record | Why it stays |
|---|---|
| Handed-in work (`submissions`, `reports`, `analysisResults`), and an assignment's group membership | The group and the lecturer keep the work they graded. Removing one student must not change what the others handed in. Rules refuse client writes; a lecturer may delete a submission. |
| Versions and paste events | They are the evidence behind the grade. Changing them afterwards would undo the point of recording them. |
| Overrides | The lecturer's final word on a grade, with who, when and why. Write-once. |
| Audit log | It records who changed what. An entry nobody can delete is the only kind worth having. |
| A super admin | Somebody must be able to run the app. Super admins can't be deleted from the app. |
| An assignment after a student started | Students' work depends on it, so only its details can be edited. |
| A workspace after its deadline, or with an unused paid AI check | The deadline job and the paid check need it. |

## Gaps that are known

- A college admin cannot delete their own account. A super admin does it, or first gives the college another admin.

## Where this is tested

| What | Where |
|---|---|
| Routes and roles | `backend/src/*/routes.test.js` |
| Stores, on the emulator | `npm run test:billing`, `npm run test:stores` |
| Rules: each allow and deny | `npm run test:rules` (`test/firestore.rules.test.js`) |
| Deleting your own account in the browser | `e2e/visual/navigation.spec.js` |
