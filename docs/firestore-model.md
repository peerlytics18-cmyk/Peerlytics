# Firestore data model

Firestore is the only database of Peerlytics. PostgreSQL was removed on purpose, so there is no database server to run.

**Status** below means:

- **Used:** the app reads or writes it now.
- **Planned:** documented only. No code or screen uses it.

## Conventions

- Times are Firestore timestamps. Some older fields hold ISO text and are kept as they are.
- There are no joins. A document carries the names its screens show (`collegeName`, `courseCode`, `className`). The backend updates the copies when the original changes.
- Class, course and assignment ids are UUIDs, because the API checks for them.
- "Only one" rules use a small extra document whose id is the thing being taken, for example `joinCodes/{code}`. It is created in the same transaction, so two people can't both get it.
- Totals use `count()` and `sum()` queries or a counter updated in a transaction. Nothing reads a whole collection to add it up.
- What a student types while writing is never stored as tracking data (`docs/privacy-notice.md`).

## Workspaces

| Collection | Status | Holds | Who writes |
|---|---|---|---|
| `groups/{id}` | Used | name, `memberIds`, `lecturerIds`, `submittedToLecturers`, deadline fields; `ownerId` and `maxPeople`; for an assignment's group also `groupNumber`, `memberNames`, `assignmentId`, `assignmentTitle`, `courseId`, `courseCode`, `className`, `wordGoal` (`{ min, max }` words or null, PEER-50), `gradesReleased`, `gradesReleasedAt`, `gradesReleasedBy` (PEER-59: false from hand-in until the lecturer releases; no field = visible, for groups handed in earlier; backend only), `anonymousMarking` (PEER-65: copied from the assignment, on unless false; lecturers see labels instead of names while `gradesReleased` is false; backend only), `individual` (one student's own workspace, id `own-{assignmentId}-{uid}`) | the backend makes every workspace and decides who is in an assignment's group; members change the rest. Only the owner (or anyone, when there is no `ownerId`) renames or deletes a workspace, and an assignment's group can't be renamed (PEER-35) |
| `groups/{id}/files`, `folders`, `versions`, `pasteEvents`, `activity`, `presence`, `feedback` | Used | workspace content and tracking. A new file or folder has `ownerId`, the person who made it; nobody can change it afterwards. A document may have `pageSetup`: paper, margins, header, footer and page numbers (PEER-47), APA style, cover page and contents (PEER-48), and `sources` and `notes`: the group's sources and footnotes by id (PEER-49) | members, see `firestore.rules`. Only a file's or folder's owner renames or deletes it (anyone, for older ones without `ownerId`) (PEER-35) |
| `users/{uid}/notifications/{id}` | Used | the bell (PEER-38): `type` (`handin`, `moved`, `invite`, `payment`, `registration`, `request`, `comment`, `info`), `message` (goes on from `actorName` when there is one), `actorName`, `actorUid`, `link` (only a screen in the app, see `src/utils/notificationLinks.js`; PEER-60 adds a module page), `read`, `createdAt` | **backend only** (`backend/src/notifications/notice.js`); the owner reads, marks read and deletes |
| `groups/{id}/notifications` | Old | hand-in notices from before PEER-38, no longer written or shown | nobody writes; members may only mark read |
| `groups/{id}/grades/{uid}` | Used | the current grade per student, with `partNotes` (`{ writing, tasks, time, edits }`, up to 500 characters each, PEER-59). Students read theirs only once the group's grades are released | lecturer, after submission |
| `groups/{id}/overrides` | Used | who changed a grade, when and why. **Write-once** | lecturer, after submission |
| `remindersSent/{group_student_deadline}` | Used | which reminder emails were sent, so nobody gets one twice | backend |
| `digestsSent/{uid}_{monday}` | Used | which weekly lecturer emails were sent (PEER-61), so nobody gets two in a week | backend |
| `documents/{fileId}` | Used | document text | student members |
| `groups/{id}/files/{fileId}/sections/{sectionId}` | Used | a document's sections (PEER-32): `title`, `parentId`, `order`, `ownerId`, `ownerName`, `editorIds`, `status`, `updatedBy`, `updatedAt`. Who owns a section decides who may write in its live document | backend only (`backend/src/sections`); members read |
| `groups/{id}/files/{fileId}/comments/{id}` | Used | comments between the students (PEER-50): a thread has `sectionId`, `quote`, `resolved`, `resolvedBy`, `resolvedByName`, `resolvedAt`; a reply has `parentId`; both `text`, `mentions`, `by`, `byName`, `at`, `editedAt?` | backend only (`backend/src/comments`); student members read, lecturers never |
| `groups/{id}/files/{fileId}/snapshots/{hash}`, `snapshotImages/{hash}` | Used | earlier versions of a section (PEER-50): `sectionId`, `kind` (`auto`, `named`, `before`), `name`, `html`, `text`, `words`, `by`, `byName`, `at`; pictures apart: `src`, `by`. **Write-once** | student members while unlocked; readers as for the file |
| `collabAuthors/{name}` | Used | per live document, which account wrote with which editor session: `clients.{clientId} = { uid, from, to, chars, bulk, seededBelow?, restored?, disputed? }` (PEER-40, `collab/src/authors.js`) | collab server only; no client reads it |
| `collabDocs/{name}` | Used | live-editing state: `group:<g>:file:<f>` for a whole file, `…:section:<id>` for one section | collab server; the backend deletes a deleted section's |
| `submissions`, `reports` | Used | handed-in work and its report (create-once): the text built from the live documents (`documentContent`) and each section's title, owner, editors, status and words as handed in (`sections`), and the sources and notes the text uses (`references`) | backend; a lecturer marks a submission as reviewed |
| `analytics/{groupId}/members` | Used | activity totals | members |

### Handing in

Only the backend writes these (`backend/src/submissions`):

| Field on `groups/{id}` | Meaning |
|---|---|
| `collegeId` | Made under this institution's plan, so the group can hand in and use the AI check. Empty: a free workspace, for writing only |
| `submission` | `{ status: running or done, by, byName, at, type, itemId, name, reportId, auto }`. A group hands in once; `auto` is true when the deadline job did it |
| `recheck` | The lecturer's one extra AI check: `{ status, by, at, reportId }` |
| `paidChecks`, `openChecks` | Left from the paid single checks sold until PEER-73. Nothing sets them any more; clients still can't write them |
| `submittedToLecturers` | The lecturers who can read the workspace, filled when it is handed in |

### Deadline fields on `groups/{id}`

| Field | Meaning |
|---|---|
| `deadline` | The original deadline as text. Kept for the screens |
| `extendedDeadline`, `extension` | A lecturer's extension, backend only |
| `deadlineAt` | **The deadline that counts**, as a timestamp: the extension if there is one, otherwise the deadline |
| `locked` | `false` until the deadline job has submitted the work, then `true` |

- `firestore.rules` stops student writes when `deadlineAt` passes, whether or not the job has run.
- The deadline job asks for `locked == false` and `deadlineAt <= now`. There is no lower limit on the time, so deadlines missed while the server slept are found on the next run. Reminders use the same query for the next few hours.
- For a module group only the backend writes `deadline` and `deadlineAt`. For a standalone workspace the browser writes them together, and members can't move them once the deadline has passed or been extended.
- A group saved by an older version of the app has no `deadlineAt`. Saving its deadline again adds it; until then only `locked` protects it, and the job does not find it.

## Classes and modules

No client reads these directly. Everything goes through `/api`.

| Collection | Status | Holds |
|---|---|---|
| `classes/{id}` | Used | `name`, `collegeId`, `ownerId`, `joinCode`, `lecturerCode`, `joinEnabled`, `lecturerIds`, `lecturers` (uid and name), `studentCount`, `createdAt` |
| `classes/{id}/members/{uid}` | Used | `name`, `email`, `role`, `joinedAt` |
| `courses/{id}` | Used | a module: `classId`, `className`, `code`, `title`, `description`, `ownerId`, `lecturerIds`, `lecturerName`, `createdAt` |
| `courses/{id}/announcements/{id}` | Used | `body`, `authorId`, `authorName`, `createdAt`, and after an edit `editedAt`, `editedBy` (PEER-37) |
| `assignments/{id}` | Used | `courseId`, `courseCode`, `classId`, `title`, `brief`, `deadline`, `rubric`, `individual`, `groupCount` (0 for individual work), `groupSize` (1 for individual work), `joinCode`, `joinOpen`, `collegeId`, `createdBy` |

| "Taken" record | Status | Makes sure that |
|---|---|---|
| `classNames/{scope and name}` | Used | a college has one 1IT (without a college, a lecturer has one) |
| `joinCodes/{code}` | Used | a code opens one thing: a class (for students or for lecturers) or an assignment's groups (students) |
| `studentClasses/{uid}` | Used | a student is in one class |
| `assignments/{id}/members/{uid}` | Used | a student is in one group per assignment, or has one own workspace in individual work |

PEER-37: lecturers edit and delete modules, announcements, assignments and empty groups through the routes in `docs/auth-contract.md`. Nothing a student wrote is deleted: an assignment goes only before any student starts it, and a group only while it is empty. A group's number is `groupNumber`; `groupCount` counts the groups there are, and a new group takes the lowest free number.

## Colleges and billing

| Collection | Status | Holds | Read by |
|---|---|---|---|
| `colleges/{id}` | Used | `name`, `type` (college, university or school), `emailDomain` (optional), `slug`, `currentLicence`, `adminUids` | super admin, that college's admin |
| `colleges/{id}/licences/{id}` | Used, behind `licensing_enabled` (off) | `plan`, `seats`, `monthlyAiBudgetUsd`, `startsOn`, `endsOn`. Setting a licence adds one. A record only: nothing that allows or refuses anything reads it; access comes from `subscriptions` | super admin, that college's admin |
| `collegeSlugs/{slug}` | Used | which college has the slug | backend |
| `collegeDomains/{domain}` | Used | which college an email domain belongs to | backend |
| `collegeRequests/{uid}` | Used | someone asking to register their institution: `type`, `name`, `emailDomain`, `position`, `lecturers`, `students`, `note`, `status` (`pending`, `approved`, `rejected`), `reason`. One per person; approving it makes the institution and its admin | that person, super admin |
| `colleges/{id}/students/{uid}` | Used | who joined a pilot by invitation (PEER-52): `name`, `email`, `joinedAt`. The pilot itself is `pilot` and `pilotStartedAt` on `colleges/{id}` | nobody (backend only) |
| `lecturerInvites/{email}` | Used | `role` (`lecturer`; in a pilot also `collegeAdmin` or `student`, with `classId`), `collegeId`, `collegeName`, `invitedBy`, `emailed`, `emailedAt` (last sent; the college admin can send it again, PEER-36). One open invitation per address; deleted when accepted | super admin, that college's admin |
| `plans/{id}` | Used (PEER-73) | `name`, `pricePerStudent`, `wordsPerStudent`, `extraPer1000` (top-up price, or null), `semesterStart`, `semesterEnd` (suggested dates), `maxStudents`, `archived` | super admin |
| `subscriptions/{id}` | Used (PEER-73) | `kind: 'semester'`, `collegeId`, `collegeName`, `plan` (a copy, so editing the plan never changes it), `seats`, `startsAt`, `endsAt` (exclusive), `status` (`pending` until its invoice is paid, then `active`; `suspended`, `cancelled`, `expired`), `wordsTotal`, `wordsUsed`, `wordsReserved`, `studentsCounted`, `warned`, `invoice`, `renewsFrom`, `source` (`invoice` or `pilot`) | super admin, that college's admin |
| `subscriptions/{id}/students/{uid}`, `/reservations/{id}` | Used (PEER-73) | the students counted against the seats; words reserved for a check (`reserved`, `final`, `released`) | nobody (backend only) |
| `invoices/{PL-yyyy-nnnn}` | Used (PEER-73) | `kind` (`subscription`, `topup`, `seats`), `collegeId`, `collegeName`, `subscriptionId`, `planId`, `planName`, `period`, `lines`, `totalNu`, `words`, `seats`, `status` (`unpaid`, `paid`, `void`), `issuedAt`, `dueOn`, `issuedBy`, `payment` (`amountNu`, `paidOn`, `bankRef`, `recordedBy`), `voidReason`. No tax lines | super admin, that college's admin |
| `aiPricing/current` | Used (PEER-74) | `pangramUsdPer1000Words`, `openaiInputUsdPer1M`, `openaiOutputUsdPer1M`, `usdToNu`, `rateOn` (the day of the rate), `monthlyCapUsd` (null: no limit), `updatedBy`, `updatedByName`, `updatedAt` | super admin |
| `aiSpend/{yyyy-mm}` | Used (PEER-74) | the month's totals: `usd`, `pangramUsd`, `openaiUsd`, `checks`, `words`, `pangramWords`, `openaiInputTokens`, `openaiOutputTokens`, `unpriced`, `byCollege.{id}` (`usd`, `words`, `checks`); and `billed` (`pangramUsd`, `openaiUsd`, `note`, `by`, `byName`, `at`), what the providers' bills said | super admin |
| `aiUsage/{id}` | Used (PEER-74), write-once | `kind: 'check'`: `at`, `month`, `collegeId`, `subscriptionId`, `reservationId`, `groupId`, `fileId`, `courseId`, `assignmentId`, `lecturerId`, `words` (counted in the pool), `detection`, `pangramWords`, `openaiInputTokens`, `openaiOutputTokens`, `pangramUsd`, `openaiUsd`, `usd`, `nu`, `usdToNu`, `rateOn`. `kind: 'adjustment'`: `words` (+ or −), `reason`, `by`, `byName`. Never any text. Deleted only with a pilot | super admin |
| `counters/invoices` | Used (PEER-73) | how many invoices were issued each year, for the next number | nobody (backend only) |
| `paymentSettings/current` | Used | `accountName`, `accountNumber`, `bank`, `dueDays`, `invoiceNote`, `refundPolicy`, `updatedBy`, `updatedByName`, `updatedAt` | see `firestore.rules` |
| `paymentJournals/{REF}` | Used (PEER-72, PEER-73) | `invoice`, `collegeId`, `at`. Made in the same transaction as recording an invoice's payment, so one bank reference pays one invoice. Deleted with a pilot | nobody (backend only) |
| `users/{uid}/notifications/plan_{collegeId}_{endsMs}_{stage}` | Used (PEER-72) | a college admin's reminder that the subscription ends within a week (`week`), within a day (`day`) or has ended (`ended`); written by `backend/src/jobs/planReminders` once per stage and end date | that admin |
| `usage/{collegeId}/months/{yyyy-mm}` | Used | AI-check words used (`words`, `byLecturer`, `byCourse`), and work handed in with and without a check (`checked`, `unchecked`) | super admin, that college's admin |
| `auditLog/{id}` | Used | `at`, `actorUid`, `actorName`, `action`, `target`, `reason`, `details`, `collegeIds` (the institutions it is about, PEER-36; older entries have none). **Write-once**, backend only | super admin; a college admin reads its own entries through `GET /api/college/activity` |

## From the old PostgreSQL tables

| Table | Firestore | Status |
|---|---|---|
| `users` | `users/{uid}` (also `theme`: `light`, `dark` or `system`, and `language`: `en` or `dz`, saved from Settings, PEER-35; `name` and `nameChangedAt` are written only by the server, PEER-45; `weeklyDigest: false` turns off the lecturers' Monday email, PEER-61) | Used |
| `colleges`, `college_domains`, `licences` | `colleges`, `collegeDomains`, `colleges/{id}/licences` | Used |
| `classes`, `class_members` | `classes`, `classes/{id}/members` | Used |
| `courses`, `announcements`, `assignments` | the same names; announcements under their course | Used |
| `enrolments` | no separate collection: students through `classes/{id}/members`, lecturers through `courses.lecturerIds` | Used |
| `workspaces`, `workspace_members` | `groups/{id}` and the "taken" records above | Used |
| `group_extensions` | `extension` on the group, with each change in `auditLog` | Used |
| `submissions`, `grades`, `overrides` | `submissions`, `groups/{id}/grades`, `groups/{id}/overrides` | Used |
| `analysis_results` | `reports` today; `analysisResults/{id}` for results recorded by the backend. **Write-once**, backend only | Planned |
| `tasks` | `groups/{id}/tasks/{id}` | Planned |
| `peer_evaluations` | `groups/{id}/peerEvaluations/{raterUid_rateeUid}` | Planned |
| `usage`, `audit_log` | `usage/{collegeId}/months`, `auditLog` | Used |

Planned collections without a rule are closed to every client, which is Firestore's default.

## Composite indexes

In `firestore.indexes.json`:

| Collection | Fields | For |
|---|---|---|
| `groups` | `locked`, `deadlineAt` | the deadline job and reminders |
| `assignments` | `courseId`, `deadline` | a module's assignments and the next one due |
| `payments` | `status`, `reviewedAt`, `amount` and `status`, `amount` | left from before PEER-73; nothing queries them any more |
| `auditLog` | `collegeIds` (array-contains), `at` desc | a college admin's activity log (PEER-36) |
| `submissions`, `reports` | unchanged | existing screens |
