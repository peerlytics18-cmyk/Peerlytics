# Auth contract: roles, claims and tokens

Status: in use. The code is in `backend/src/auth/`.

This is the contract between the frontend, the backend, `collab/` and `firestore.rules`. If anything here has to change, change this file in the same PR.

## 1. Roles

| Role | Who | How they get it |
|---|---|---|
| `student` | Writes in group workspaces | Given to every new account without a lecturer invitation, once the email is verified |
| `lecturer` | Runs courses, reads submitted workspaces, grades | Invited by a college admin, by exact email address |
| `collegeAdmin` | Manages one college's courses and lecturers | Set by a superAdmin |
| `superAdmin` | Runs the whole platform | Set by a superAdmin (the first one by script, section 6) |

Rules:

- **Nobody chooses a role.** A new account has none until its email address is verified. The server then makes it a `lecturer` if a college admin invited that exact address, and a `student` (a free account) otherwise. Sharing a college's email domain is not enough, because students have those addresses too.
- Only a superAdmin can set `collegeAdmin` or `superAdmin`, or change a role that is already set.
- **Nobody can change their own role** after it is set, including a superAdmin. This stops self-promotion and stops the last superAdmin locking themselves out.
- The old `admin` role becomes `superAdmin` during migration (section 6).

## 2. Claim shape

Roles live in Firebase Auth **custom claims**. Only the backend sets them, through the Admin SDK.

```json
{ "role": "student", "collegeId": null }
```

| Claim | Type | Meaning |
|---|---|---|
| `role` | `"superAdmin" \| "collegeAdmin" \| "lecturer" \| "student"`, or absent | Absent means the account is not set up yet |
| `collegeId` | string or `null` | The user's college. A `colleges/{id}` id (`docs/firestore-model.md`). Required for `collegeAdmin` and `lecturer`. Always `null` for `superAdmin`. |

No other custom claims. Don't put names, emails or group IDs in claims: they would go stale, and they make every token larger.

**Mirror field.** Until K3 (step 1.8) moves `firestore.rules` onto `request.auth.token.role`, the backend also writes the same role to `users/{uid}.role`. Clients can't write that field (the rules block it). The claim is the source of truth; the mirror exists only so today's rules keep working.

## 3. Frontend: getting and sending the ID token

- Sign-in methods: email and password, and Google (Firebase Auth's `GoogleAuthProvider`, an OpenID Connect provider). Keep Firebase's "one account per email address" setting on, so a student who uses both methods with the same email keeps one account.
- Read the role from the token, not from Firestore:

  ```js
  const { claims } = await auth.currentUser.getIdTokenResult();
  const role = claims.role ?? null;          // null => ask the server to set the account up
  const collegeId = claims.collegeId ?? null;
  ```

- Send the token on every backend call except `/api/health`:

  ```js
  const token = await auth.currentUser.getIdToken();   // the SDK refreshes it automatically
  fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  ```

- After `POST /api/auth/setup` or `/accept-invite` succeeds, call `getIdToken(true)` once to force a refresh, because the old token doesn't contain the new claim yet.
- If a call returns `401` with code `TOKEN_REVOKED`, the user's role was changed by an admin. Sign them out and ask them to sign in again.
- Never decide what someone may do from the UI alone. The UI hides things based on the role; the backend and the rules enforce them.

## 4. Backend: reading the token

Middleware in `backend/src/auth/`:

- `requireAuth`:
  1. Reads `Authorization: Bearer <idToken>`.
  2. Calls `admin.auth().verifyIdToken(idToken, true)`. The `true` also rejects revoked tokens.
  3. Sets `req.user = { uid, email, role, collegeId }`, where `role` and `collegeId` come from the claims (`null` when absent).
- `requireRole(...roles)`: runs after `requireAuth` and returns `403` unless `req.user.role` is one of `roles`.
- Every route uses `requireAuth` except `GET /api/health` and `POST /api/auth/password-reset` (PEER-67, for someone who can't sign in; limited per address and IP, see `docs/email.md`). Every route except the two `/api/auth/*` routes below also needs a role.
- `collab/` verifies tokens the same way. It receives the token in the Hocuspocus `token` field instead of a header.

Errors are JSON with the HTTP status below. `error` is the human-readable message the existing frontend already shows; `code` is for programs to check.

```json
{ "error": "Your session has expired. Please sign in again.", "code": "TOKEN_EXPIRED" }
```

| Status | `code` | When |
|---|---|---|
| 401 | `NO_TOKEN` | No `Authorization: Bearer` header |
| 401 | `TOKEN_INVALID` | The token fails verification |
| 401 | `TOKEN_EXPIRED` | The token has expired |
| 401 | `TOKEN_REVOKED` | The user's tokens were revoked (role changed) |
| 403 | `NO_ROLE` | Signed in, but the account is not set up yet |
| 403 | `FORBIDDEN` | The role isn't allowed on this route |
| 400 | `INVALID_BODY` | The body fails the Zod schema |
| 409 | `ROLE_ALREADY_SET` | The account already had another role before custom claims |
| 403 | `CANNOT_CHANGE_OWN_ROLE` | An admin tried to change their own role |
| 404 | `USER_NOT_FOUND` | The target uid doesn't exist |

## 5. Endpoints

### `GET /api/auth/me`

Requires `requireAuth` only, so it works before the account has a role.

`200` `{ "uid": "…", "email": "…", "role": "student" | null, "collegeId": null, "invite": { "collegeName": "…", "role": "lecturer" | "collegeAdmin" | "student" } | null }`. `invite` is an open invitation for the caller's verified address. Only a pilot test (PEER-52) invites an admin or a student.

### `POST /api/auth/setup`: give a new account its role

Requires `requireAuth` and a verified email address. The body is `{}`; sending a role is refused.

- `200` `{ "role": "student" | "lecturer", "collegeId": …, "collegeName": … }`. It sets the claim and the `users/{uid}` mirror. An account that already has a role keeps it. An invited address uses up its invitation (`lecturerInvites/{email}`) and writes to `auditLog`.
- `403 EMAIL_NOT_VERIFIED`, `400 INVALID_BODY`.

### `POST /api/auth/accept-invite`: an existing account becomes a lecturer

Same body and answer. The person is asked first, because a lecturer can no longer write in student workspaces.

- `404 INVITE_NOT_FOUND`, `409 AT_ANOTHER_COLLEGE`, `403 FORBIDDEN` for admins.

### `POST /api/college-requests`: ask to register an institution

Only a free account (`student`). Body: `{ type, name, emailDomain, position, lecturers, students, note }`.

- `201` `{ "status": "pending" }`, `409 REQUEST_PENDING`, `400 INVALID_BODY`, `429 TOO_MANY_TRIES`.
- A super admin answers with `POST /api/billing/college-requests/:uid/approve` or `/reject` (`{ reason }`). Approving makes the institution and gives the person the `collegeAdmin` role, so they must sign in again.

### `POST /api/admin/users/:uid/role`: set anyone's role

Requires `requireAuth` and `requireRole('superAdmin')`.

Body: `{ "role": "superAdmin" | "collegeAdmin" | "lecturer" | "student", "collegeId": string | null }`. `collegeId` is optional and defaults to `null`, but a `collegeAdmin` or `lecturer` needs one (`400` otherwise).

- `200` `{ "uid": "…", "role": "…", "collegeId": … }`. It sets the claim and the mirror, then revokes the target's refresh tokens so their old role stops working straight away.
- `403 CANNOT_CHANGE_OWN_ROLE` if `:uid` is the caller.
- `404 USER_NOT_FOUND` if `:uid` doesn't exist.
- `404 COLLEGE_NOT_FOUND` if `collegeId` names no college.
- PEER-41: such a lecturer also hands over their classes and modules at the old college, as when deleted (section 5, "Editing and deleting accounts"): with an optional `successorId` in the body, `409 HAND_OVER_REQUIRED` without one when they own any, `400 SUCCESSOR_INVALID` for someone who can't take over. Nothing changes until the hand-over is written.
- Every change is recorded in the Firestore `auditLog`: who, whom, the old role and college, the new role and college, and when.

### Institutions and the college admin's screens (PEER-36)

| Route | Who | Body | Does |
|---|---|---|---|
| `PATCH /api/billing/colleges/:id` | superAdmin | `{ name, type, emailDomain, reason? }` | Changes the institution. A new domain must be free (`409 DOMAIN_TAKEN`); the old one is let go. The name also changes on its subscriptions and open invitations; invoices keep the name they were issued under |
| `POST /api/billing/colleges/:id/remove` | superAdmin | `{ reason }` | Removes it. Refused with `409` while it has a running, upcoming or suspended subscription (`PLAN_RUNNING`), an unpaid invoice (`PAYMENT_PENDING`), lecturers (`LECTURERS_REMAIN`), classes (`CLASSES_REMAIN`) or workspaces (`WORKSPACES_REMAIN`). Its admins become students and are signed out; invitations and the domain go; subscriptions, invoices and the audit log stay |
| `GET /api/college/classes` | collegeAdmin | – | `{ classes: [{ id, name, lecturers, students, createdAt, modules, orphaned }], students, formerLecturers }` for their college (PEER-41: `formerLecturers` hold classes or modules but are no longer lecturers there) |
| `GET /api/college/activity` | collegeAdmin | `?from=YYYY-MM-DD&to=YYYY-MM-DD`, both optional | `{ entries }`: the newest 200 audit entries whose `collegeIds` contain their college, on those days (PEER-51) |
| `GET /api/college/usage` | collegeAdmin | `?month=YYYY-MM`, or `?from=YYYY-MM&to=YYYY-MM` (up to 12 months) | AI checks in total, per month (`byMonth`) and per lecturer (`byLecturer`); this month by default |
| `POST /api/college/invites/:email/resend` | collegeAdmin | – | Emails an open invitation again. `503 EMAIL_OFF` without email set up, `502 EMAIL_FAILED` when sending fails |

A payment's `method` must be one of the apps in Payment settings (`400 METHOD_NOT_ACCEPTED`).

### Editing and deleting modules, assignments, groups and plans (PEER-37)

| Route | Who | Body | Does |
|---|---|---|---|
| `PATCH /api/courses/:id` | a lecturer of the module | `{ code?, title?, description? }` | Changes the module. A new code is also written on its assignments and groups in the same transaction (`409 TOO_MANY_TO_UPDATE` past 450 of them) |
| `DELETE /api/courses/:id` | the lecturer who made it | – | Only without assignments (`409 COURSE_NOT_EMPTY`); its announcements go too |
| `PATCH /api/courses/:id/announcements/:aid` | a lecturer of the module | `{ body }` | Saves the new text with `editedAt` |
| `DELETE /api/courses/:id/announcements/:aid` | a lecturer of the module | – | `404 ANNOUNCEMENT_NOT_FOUND` if it is gone |
| `PATCH /api/assignments/:id` | a lecturer of the module | also `{ title?, brief? }` | A new title is written on every workspace of the assignment. Deadlines still change through extensions |
| `DELETE /api/assignments/:id` | a lecturer of the module | – | Only before any student starts: `409 WORK_HANDED_IN` or `409 STUDENTS_STARTED` otherwise. Its empty workspaces and its code go |
| `DELETE /api/assignments/:id/groups/:gid` | a lecturer of the module | – | One empty group of group work (`409 GROUP_NOT_EMPTY`), never the last (`409 LAST_GROUP`). The next group added takes the lowest free number |
| `DELETE /api/billing/plans/:id` | superAdmin | – | Only a plan no subscription was sold on (`409 PLAN_IN_USE`); otherwise archive it |

Deleting a module, an assignment, a group or a plan writes an `auditLog` entry in the same transaction. The college's admin sees the lecturer's entries in their activity log.

### Notifications (PEER-38)

Only the server writes notifications; `firestore.rules` refuse every client create, and an owner may only set `read: true` or delete theirs. The server writes them when a lecturer moves a student, when work is handed in (to each lecturer of the workspace), when a payment or registration is answered, and to every super admin when a payment or a registration request comes in.

| Route | Who | Body | Does |
|---|---|---|---|
| `POST /api/groups/:groupId/invite-notice` | student or lecturer in the workspace | `{ uid }` | Tells `uid` they were added to the workspace (`users/{uid}/notifications/invite_{groupId}`, so asking again replaces it). `404 NOT_FOUND` unless the caller is in the workspace, `409 NOT_A_MEMBER` unless `uid` is too, `429` past 20 a minute |

A notification's `link` is never an address: it is `{ view: 'workspace', groupId, fileId? }`, `{ view: 'submitted', groupId }` or `{ view: 'admin', screen }`, checked by `cleanLink` when written and again when shown.

### Editing and deleting accounts (PEER-35)

| Route | Who | Body |
|---|---|---|
| `PATCH /api/billing/users/:uid` | superAdmin | `{ "name": "…" }` (1 to 100 characters) |
| `POST /api/billing/users/:uid/delete` | superAdmin | `{ "reason": "…", "successorId"?: "…" }` |
| `PATCH /api/college/lecturers/:uid` | collegeAdmin | `{ "name": "…" }` |
| `POST /api/college/lecturers/:uid/delete` | collegeAdmin | `{ "reason": "…", "successorId"?: "…" }` |
| `DELETE /api/college/lecturers/:uid` (remove, PEER-41 body) | collegeAdmin | `{ "successorId"?: "…" }` |
| `POST /api/college/former-lecturers/:uid/hand-over` | collegeAdmin | `{ "reason": "…", "successorId": "…" }` |

- A super admin can edit or delete anyone except a super admin (`403 SUPERADMIN_LOCKED`). A college admin only a lecturer of their own college, taken from the token (`404 LECTURER_NOT_FOUND` otherwise). Nobody can do it to themselves here (`403 CANNOT_CHANGE_SELF`); they use Profile settings.
- Editing changes the name in Firebase Auth, `users/{uid}` and the person's seat.
- Deleting takes the person out of every workspace's `lecturerIds` and `submittedToLecturers`, and out of `memberIds` except in an assignment's groups, so work handed in stays with its group. It deletes their seat, any open `lecturerInvites/{email}` and `users/{uid}`, then the Firebase Auth account.
- Both write an `auditLog` entry in the same batch.
- PEER-41, handing over: classes and modules keep their lecturer's uid, so a lecturer who owns a class or module, or is its only lecturer, can't be deleted or removed without `successorId` (`409 HAND_OVER_REQUIRED`). The successor must be an active lecturer of the same college (`400 SUCCESSOR_INVALID`). They become the owner (`ownerId`, `lecturerName`), take the leaver's place in `lecturerIds`, `lecturers` and the class's `members`, and in the groups' `lecturerIds` and `submittedToLecturers`, so they see what was handed in. `GET /api/college/lecturers` says per lecturer whether a hand-over is needed (`mustHandOver`).
- Classes and modules left by someone who is no longer a lecturer at the college (deleted or removed before PEER-41) are listed by `GET /api/college/classes` in `formerLecturers`, and `hand-over` gives them to a lecturer (`409 STILL_A_LECTURER` for a current one, `404 NOTHING_TO_HAND_OVER` when nothing is left). The code is `backend/src/billing/handOver.js`.

### Deleting your own account (PEER-42)

| Route | Who | Body |
|---|---|---|
| `POST /api/account/delete` | student, lecturer | `{ "confirm": "DELETE" }` |

- The token must come from a sign-in in the last five minutes (`auth_time`), otherwise `401 RECENT_SIGN_IN_REQUIRED`; the app signs in again with the password or Google first. Admins get `403 ADMIN_SELF_DELETE`.
- It does what an admin's delete does (above), and also takes the student out of their class (`studentCount` goes down) and deletes their inbox. A lecturer who must hand over gets `409 HAND_OVER_REQUIRED`; there is no `successorId` here, because the college admin chooses.
- The whole table of who may create, read, update and delete what is `docs/crud.md`.

### Settings: name, test notification and two-step sign-in (PEER-45)

- `PATCH /api/account/name` `{ name }`, every role: once every 30 days (`409 NAME_TOO_SOON`; `409 NAME_UNCHANGED` for the same name). It saves `users/{uid}.name` and `nameChangedAt`; `firestore.rules` refuse both from the browser.
- `POST /api/account/test-notification`, every role: one notification in the caller's own inbox, at most 3 a minute.
- `POST /api/billing/users/:id/reset-two-step` `{ reason }`, super admin: removes the authenticator app, signs the person out and writes the audit log.
- Passwords are checked by Firebase in the browser. After 5 wrong tries the app makes that browser wait 15 minutes (`src/utils/tryLimit.js`). This is a courtesy limit that clearing the browser's data removes; Firebase's own limit on its servers is the real protection.

## 6. Setup and migration

- **First superAdmin:** a one-off script in `backend/src/auth/` run with `FIREBASE_SERVICE_ACCOUNT` set, for example `node backend/src/auth/set-role.js <uid> superAdmin`. It is not an HTTP route.
- **Existing accounts:** a one-off migration copies `users/{uid}.role` into claims, mapping `admin` to `superAdmin`. Accounts without a valid role get no claim and are set up on their next sign-in.

## 7. Config

| Variable | Used by | Purpose |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | backend, collab | Service-account JSON for the Admin SDK (already used by the reminder emails) |
| `CORS_ORIGIN` | backend | The website origin. Always set it on a deployed backend: when it is empty, any origin is accepted. |
| `FIREBASE_AUTH_EMULATOR_HOST` | tests only | Points the Admin SDK at the Auth emulator |

## 8. Out of scope here

- Rules that read `request.auth.token.role` directly: K3 (step 1.8).
- Course-level permissions (which lecturer teaches which course): they come from the course's `lecturerIds` in Firestore, not from claims.

### Plans, semester subscriptions and invoices (PEER-73)

Only a super admin; every change writes an `auditLog` entry in the same transaction. Bodies are checked with Zod (`backend/src/billing/schemas.js`).

| Route | Body | Does |
|---|---|---|
| `POST /api/billing/plans`, `PUT /api/billing/plans/:id` | `{ name, pricePerStudent, wordsPerStudent, extraPer1000?, semesterStart?, semesterEnd?, maxStudents? }` | Makes or changes a plan. Subscriptions already sold keep their copy |
| `POST /api/billing/plans/:id/archive` | `{ archived }` | Takes a plan off sale, or puts it back |
| `POST /api/billing/subscriptions` | `{ collegeId, planId, seats, startOn, endOn, reason? }` | A `pending` subscription and its invoice. `409 PLAN_ARCHIVED`, `TOO_MANY_SEATS` (over the plan's `maxStudents`) |
| `POST /api/billing/subscriptions/:id/renew` | `{ seats?, startOn, endOn, reason? }` | The next semester on the same plan, with a new invoice |
| `POST /api/billing/subscriptions/:id/top-up` | `{ words, pricePer1000?, reason? }` | An invoice for extra words, rounded up to the thousand |
| `POST /api/billing/subscriptions/:id/seats` | `{ seats, reason? }` | An invoice for more students and their words |
| `POST /api/billing/subscriptions/:id/suspend`, `/resume`, `/cancel` | `{ reason }` | Cancel only while it waits for payment |
| `POST /api/billing/invoices/:no/pay` | `{ amountNu, paidOn, bankRef }` | Records the bank transfer: the exact total, a day not in the future, a bank reference used once (`paymentJournals`). Only then does the subscription start, or the words or seats get added, and the college admins are told. `409 DATES_OVERLAP` when a paid subscription would overlap another active or suspended one (resuming checks the same) |
| `POST /api/billing/subscriptions/:id/adjust` | `{ words, reason }` | PEER-74: gives words back (+) or takes them away (−) without an invoice. `409 BELOW_USED` below what is used or being checked |
| `PUT /api/billing/ai-pricing` | `{ pangramUsdPer1000Words, openaiInputUsdPer1M, openaiOutputUsdPer1M, usdToNu, rateOn, monthlyCapUsd }` | PEER-74: prices in US dollars, the rate with its day, the monthly limit (null: none) |
| `PUT /api/billing/ai-spend/:month/billed` | `{ pangramUsd, openaiUsd, note? }` | PEER-74: what the providers billed for a month, for reconciliation. `400 FUTURE_MONTH` |
| `POST /api/billing/invoices/:no/void` | `{ reason }` | An unpaid invoice is cancelled; a pending subscription it was for is cancelled too |

`GET /api/lecturer/ai-words` (lecturer, PEER-74): `{ subscription: { startsAt, endsAt, pool } | null, words, checks, byCourse: [{ courseId, words, checks }] }`, only the caller's own words in their institution's running subscription (the institution comes from the token).

## Pilot testing (PEER-52)

A pilot is an institution with `pilot: true` and a free, active semester subscription (`subscriptions/{id}.source` is `pilot`) with a word pool of `seats × wordsPerStudent`. Everything else works as for any institution. The code is `backend/src/billing/pilots.js`.

| Route | Who | Body | What it does |
|---|---|---|---|
| `GET /api/billing/pilots` | superAdmin | – | Every pilot, its people and what removing it deletes |
| `POST /api/billing/pilots` | superAdmin | `{ name, type, email, seats, wordsPerStudent, days }` | Makes the institution and its subscription, and invites `email` as its admin. `409 IS_ADMIN`, `AT_ANOTHER_COLLEGE`, `ALREADY_INVITED` |
| `POST /api/billing/pilots/:id/remove` | superAdmin | `{ reason, everyone? }` | Deletes everything under it, see below. `409 NOT_PILOT` for any other institution |
| `POST /api/billing/legacy/clear` | superAdmin | `{ confirm: "DELETE", reason }` | PEER-73: deletes the billing records from before semester subscriptions (old plans and subscriptions, payments and their journal keys, lecturer seats, check counters, paid single checks) and answers with the counts. Invoices, semester subscriptions and the audit log stay |
| `GET /api/college/students` | collegeAdmin | – | The institution's students and open student invitations |
| `POST /api/college/student-invites` | collegeAdmin of a pilot | `{ email, classId? }` | Invites a student, into a class when one is given. `409 NOT_PILOT`, `NOT_A_STUDENT`, `ALREADY_STUDENT`, `ALREADY_INVITED` |
| `DELETE /api/college/students/:id` | collegeAdmin of a pilot | – | The student leaves the institution and its class; the account stays |

Removing a pilot deletes its classes, modules, assignments, workspaces, documents, live text, reports, submissions, invoices, usage, invitations and subscriptions. Its admins, lecturers and students made since it started lose their accounts. Older accounts become free accounts, unless `everyone` is true. Nobody who belongs to another institution is deleted. The audit log stays.
