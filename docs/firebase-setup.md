# Firebase setup and deployment

How to set up Firebase for Peerlytics, and how to put the app online. Sections 1 to 6 are done once. Section 7 is the deployment.

Merging `develop` into `main` deploys the app from GitHub once CI has passed (section 7). Pull requests and `develop` are only tested, without secrets.

> **Never put real keys in any file in the repo.** Real values go only in your own `.env`, which git ignores, and in the hosts' environment settings. `.env.example` lists the names with empty values.

## 1. What you need

- A Firebase project. The repo's default project is in `.firebaserc`; use `firebase use <project-id>` to pick another.
- The Firebase CLI: `npm install -g firebase-tools`, then `firebase login`.
- **Authentication** with Email/Password turned on (console → Build → Authentication → Sign-in method).
- **Cloud Firestore** in production mode (console → Build → Firestore Database).
- **Remote Config** (console → Run → Remote Config) for the feature flags.

## 2. The web config (website)

1. Console → Project settings (gear icon) → **General** → **Your apps**.
2. If there is no web app yet, click the `</>` icon, give it a name and register it. Hosting does not need to be ticked.
3. Under **SDK setup and configuration**, choose **Config**. Copy the six values into your `.env`:

| `firebaseConfig` key | `.env` name |
|---|---|
| `apiKey` | `VITE_FIREBASE_API_KEY` |
| `authDomain` | `VITE_FIREBASE_AUTH_DOMAIN` |
| `projectId` | `VITE_FIREBASE_PROJECT_ID` |
| `storageBucket` | `VITE_FIREBASE_STORAGE_BUCKET` |
| `messagingSenderId` | `VITE_FIREBASE_MESSAGING_SENDER_ID` |
| `appId` | `VITE_FIREBASE_APP_ID` |

These values end up in the built website, where anyone can read them; `firestore.rules` is what protects the data. They still belong in `.env` and the build settings, not in a file in the repo. Without them the website shows a "Firebase required" screen.

## 3. A service account key (backend and collab server)

The backend uses the Admin SDK for roles (custom claims), the billing and college admin routes, the deadline lock and the reminder emails. The collab server uses it to check ID tokens and store documents.

1. Console → Project settings → **Service accounts** → **Generate new private key**. A JSON file downloads.
2. Keep the file **outside the repo folder** (for example in your Documents folder). Never commit it or send it in chat.
3. Set `FIREBASE_SERVICE_ACCOUNT` to either:
   - the file's path, relative to `backend/` (or absolute); or
   - the JSON itself on one line, in single quotes: `FIREBASE_SERVICE_ACCOUNT='{"type":"service_account",...}'`.

If a key gets out, delete it on the same Service accounts page (Manage service account permissions → Keys) and generate a new one.

## 4. Where each value goes

| Value | Local development | Backend host | Collab host | Website build |
|---|---|---|---|---|
| `VITE_FIREBASE_*` (six) | `.env` | — | — | `.env` on the computer that builds it |
| `VITE_API_URL`, `VITE_COLLAB_URL` | `.env` (empty) | — | — | `.env` when building; see section 7 |
| `FIREBASE_SERVICE_ACCOUNT` | `.env` | the host's environment settings, as the JSON itself | the same | never |
| `CORS_ORIGIN`, `PORT`, `PANGRAM_API_KEY`, `OPENAI_API_KEY`, `HF_API_KEY`, `VWT_API_KEY`, `SMTP_*`, `BREVO_API_KEY` | `.env` | the host's environment settings | — | never |
| `COLLAB_ENABLED`, `COLLAB_DEBOUNCE_MS` | `.env` | the host's environment settings (optional) | — | never |
| `COLLAB_PORT` | `.env`, only for a separate collab server | — | the host's environment settings | never |

The API runs live editing itself at `/collab` (backend/src/collab/attach.js), so on Render there is no separate collab host: leave `VITE_COLLAB_URL` empty and the website uses `wss://<VITE_API_URL host>/collab`. A separate collab server (`node collab/src/index.js`) is only for local runs.

`.env.example` lists every name with a one-line comment.

## 5. Password reset emails

"Forgot password?" on the sign-in page (`/forgot-password`) sends Firebase's reset email. Two settings in console → Authentication → **Templates** → **Password reset**:

- **Action URL** (pencil icon → *Customize action URL*): set it to `https://<your-site>/reset-password`. The link then opens the app's own page, styled like sign-in. If you leave the default, Firebase's own page resets the password and then returns to `/login`; both work.
- **Sender name and reply-to**: optional; set them so the email looks like it comes from Peerlytics.

The site's domain must be in Authentication → Settings → **Authorized domains** (`localhost` is there by default). The page never says whether an email address has an account.

### Email verification

Sign-up with email and password sends Firebase's **Email address verification** email. Until the link is clicked, the app shows a "Check your email" screen (with *Resend email*) instead of the dashboard. Google accounts and the two admin roles are not held.

- Firebase uses **one action URL for all templates**. With it set to `/reset-password` as above, verification links open the same page, which sees `mode=verifyEmail` and confirms the address (`src/components/EmailAction.jsx`). With the default URL, Firebase's own page confirms it; the user then presses *I've verified my email*.
- Accounts that signed up with a password **before this change** and never verified will see the "Check your email" screen on their next sign-in. They press *Resend email* and click the link. To let one through without the email, mark it verified in the Admin SDK (`auth.updateUser(uid, { emailVerified: true })`).

### Institutions register

Someone with a verified account opens `/register-institution` (linked from the sign-up page and the profile) and sends a short form. A super admin approves or refuses it under Institutions. Approving makes the college, university or school and turns that person into its admin, who signs in again and chooses a plan. A super admin can also add an institution and appoint its admin directly.

### Lecturers are invited

Nobody chooses a role at sign-up. The college admin invites a lecturer's exact address (Lecturers → Invite lecturer). When that address is verified, the account becomes a lecturer there. Someone who already had an account sees the invitation on the dashboard and accepts it. Everyone else gets a free account with unlimited workspaces of their own and up to 5 people in each.

The institution's email domain is optional. When it is set, it only stops typing mistakes in invitations.

### Two-step sign-in

People can add an authenticator app (Google Authenticator, Microsoft Authenticator) in Settings → Security. Firebase keeps the secret and checks the codes. It is off until these are done once, in this order:

1. Firebase console → Authentication → Settings → **Blocking functions** (it has a lock) → **Upgrade to enable**. This upgrades to **Authentication with Identity Platform**. It has a free monthly allowance; check the limits the console shows.
2. From the repo root, with `FIREBASE_SERVICE_ACCOUNT` in `.env`: `node backend/src/auth/two-step.js enable`.
3. Remote Config → **Client** tab: `mfa_enabled` = `true` (Boolean), then publish.
4. Turn it on for your own account first, log out, and sign in with a code.

Someone who lost their phone: a super admin opens Users → Edit → "Reset two-step sign-in" (a reason goes in the audit log). If the super admin is the one locked out: `node backend/src/auth/two-step.js reset <uid>`.

The Auth emulator has no authenticator codes, so step 4 is the real check.

## 6. Roles

Roles are Firebase custom claims (`superAdmin`, `collegeAdmin`, `lecturer`, `student`), mirrored to `users/{uid}.role`. The backend checks them on every request except `/api/health`.

- **First super admin.** Sign up in the website, copy your UID from console → Authentication, then run, from the repo root:

  ```bash
  node backend/src/auth/set-role.js <uid> superAdmin
  ```

  Sign out and in again so the new claim reaches the browser. After that, super admins change roles on the **Users** screen. A super admin can't be demoted, and nobody can be made a super admin, from the screens; use the script for that.
- **College admins** are appointed by a super admin on the **Institutions** screen (colleges, universities and schools). The person signs up first.
- **Existing accounts from before custom claims:** run once, after the backend is deployed:

  ```bash
  node backend/src/auth/migrate-roles.js --dry-run   # shows what would change
  node backend/src/auth/migrate-roles.js
  ```

## 7. Deploy

Merging `develop` into `main` puts the app online. When CI passes on `main`, `.github/workflows/deploy.yml` deploys that commit:

1. Firestore rules and indexes.
2. The API on Render, through its deploy hook. It waits until `/api/health` answers with that commit (`commit`, from Render's `RENDER_GIT_COMMIT`).
3. The website on Firebase Hosting, built with the repository variables, and checks that it loads.

If CI fails, nothing is deployed. If the API doesn't start, the website is left as it was. **Actions → Deploy → Run workflow** (branch `main`) deploys `main` again.

| Part | Where it runs |
|---|---|
| Website (`dist/`) | Firebase Hosting, `https://<project-id>.web.app` |
| Rules and indexes | Firestore |
| API (`backend/`) | Render, free plan (`render.yaml`) |
| Live editing (`collab/`) | Inside the API on Render, at `wss://<api>/collab`. Render's build installs `collab/` too. Turn on `yjs_enabled` (and `doc_tabs_enabled` for sections) in Remote Config to use it. Render's free plan sleeps when idle: the first person to open a document afterwards waits up to a minute while it wakes, with "Connecting…" on screen |

### Once: the Firebase key for GitHub

1. Google Cloud console → project `peerlytics-4367c` → **IAM & Admin → Service accounts → Create service account**, for example `github-deploy`.
2. Give it the role **Firebase Admin**. If a deploy later fails with a permission error, add the role the error names.
3. Open it → **Keys → Add key → JSON**. A file downloads.
4. GitHub → **Settings → Secrets and variables → Actions → Secrets → New repository secret**: name `FIREBASE_SERVICE_ACCOUNT`, value the whole file. Then delete the file.

### Once: the API on Render

1. Sign in at render.com with GitHub and allow it to read this repository.
2. **New → Blueprint**, choose the repository. Render reads `render.yaml` and makes `peerlytics-api` in Singapore on the free plan.
3. When it asks for `FIREBASE_SERVICE_ACCOUNT`, paste a service account key's JSON on one line. Use another key than GitHub's (Service accounts → `firebase-adminsdk-…` → Keys → Add key), so either can be replaced alone.
4. Add any of these you have under **Environment**: `PANGRAM_API_KEY`, `OPENAI_API_KEY`, `HF_API_KEY`, `VWT_API_KEY`, `SMTP_USER`, `SMTP_PASS`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `BREVO_API_KEY`. A missing one is shown as unavailable. Render's free plan blocks email ports (SMTP times out), so there use Brevo (PEER-63): verify your sender address in Brevo, create an API key, and set `BREVO_API_KEY` and `SMTP_FROM` (`Peerlytics <you@gmail.com>`); then press "Send a test email" on the super admin's home.
5. **Settings → Build & Deploy**: Auto-Deploy must be **Off** (the workflow deploys after CI). Copy the **Deploy Hook** URL.
6. GitHub → new repository secret `RENDER_DEPLOY_HOOK` with that URL. It works like a password.
7. Note the service's address, for example `https://peerlytics-api.onrender.com`.

If the website has another address too, add it to `CORS_ORIGIN` on Render (comma-separated).

### Once: the website's settings

GitHub → **Settings → Secrets and variables → Actions → Variables → New repository variable**, one for each. These are not secret: they end up in the website anyway.

| Variable | Value |
|---|---|
| `VITE_API_URL` | the Render address, with `https://` and without `/api` |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | the same as in your `.env` (Firebase console → Project settings → Your apps) |
| `FIREBASE_PROJECT_ID` | optional; `peerlytics-4367c` when not set |
| `KEEP_API_AWAKE` | optional; `true` turns on `.github/workflows/keep-awake.yml` |

The deploy stops at its first step and names anything that is missing.

### The free plan sleeps

Render's free plan stops the API after 15 minutes without a request. The next visit waits 30 to 60 seconds, reminder emails are only sent while it is awake, and work that was due is handed in when it wakes. Deadlines still hold, because `firestore.rules` stops writing at the deadline. With `KEEP_API_AWAKE=true`, `keep-awake.yml` asks `/api/health` every 10 minutes, which keeps one free service awake within Render's free hours. Some free hosts block email ports, so invitations are recorded but not emailed.

### Check it

1. The Deploy run is green, and its summary links the website and the API.
2. Open the site, sign in as the super admin, and open Institutions and Plans.
3. Open **Payment settings** and enter the bank account every payment goes into (account name, account number, bank), the verification message and the refund policy, then **Save settings**. Until then nobody is shown where to pay. People pay with their bank's app and send the journal number and the app they used.
4. Sign up with a new address, verify it and make a workspace.
5. Optional: `BASE_URL=https://<project-id>.web.app/ API_URL=https://<api-address> npm run test:e2e:staging`.

### Going back

- **Website:** Firebase console → Hosting → release history → **Rollback**.
- **API:** Render → the service → Events → an earlier deploy → **Rollback**.
- **Rules:** Firebase console → Firestore → Rules → history. Or revert the change on `develop`, merge it into `main`, and everything deploys again.

### By hand

Only when GitHub can't deploy: put the values in `.env`, then `firebase deploy --only firestore:rules,firestore:indexes`, start a manual deploy on Render, and when `/api/health` answers, `npm run build && firebase deploy --only hosting`. Make `VITE_API_URL` empty in `.env` again afterwards, or your local website will use the live API.

## 8. Remote Config

**Remote Config.** Run `firebase deploy --only remoteconfig` once, for a new project. Deploying `remoteconfig.template.json` **replaces** the live template, so every flag goes back to its default (off). To change one flag, change it in the console instead (Run → Remote Config → edit the parameter → Publish changes). See [feature-flags.md](feature-flags.md).

## 9. Cost

- **Free Spark plan.** Firestore includes 50,000 reads, 20,000 writes and 20,000 deletes a day, and 1 GiB of storage. When a daily limit is reached, Firestore refuses requests until the next day. Check the current numbers on the Firebase pricing page.
- **No file storage.** Payments are checked by their journal number, so the app does not use Cloud Storage and does not need the Blaze plan for it.
- **Move to Blaze before real colleges use it.** A daily limit reached on a deadline day would stop students from saving.
- **Set a budget alert first:** Google Cloud console → Billing → Budgets & alerts. An alert only sends an email; it does not stop the spending.
- **What uses the most reads:** open live screens, such as the files and activity of a workspace. The deadline job reads only the groups that are due, at least one read a minute (about 1,440 a day).
- **Not part of Firebase's free plan:** the API, the live-editing server and LanguageTool need somewhere to run. Firebase Hosting only serves the website.

## 10. Local emulators

For tests and screenshots without a real project:

```bash
npm run test:rules      # Firestore rules
npm run test:billing    # billing and college admin store
npm run test:stores     # classes, modules, colleges and licences
npm run test:visual     # screenshots (SHOT_DIR=..., SHOT_ADMIN=true for the admin screens)
```

To run the website against the emulators yourself, set `VITE_USE_EMULATORS=true` in `.env` and start them with `firebase emulators:start --only auth,firestore --project demo-peerlytics`. Emulator data is test data only and never goes to a real project.
