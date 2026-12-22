# Peerlytics

[![CI](https://github.com/shoc05/Peerlytics/actions/workflows/ci.yml/badge.svg)](https://github.com/shoc05/Peerlytics/actions/workflows/ci.yml)

Group writing for schools, colleges and universities. Students write together, the app shows who did what, and the lecturer gets a report and a suggested grade for each student.

## What it does

- **Workspaces** with an editor, autosave, version history and paste detection.
- **Classes and modules.** Lecturers make a class, its modules and assignments. Students join with a code or a link.
- **Handing in.** A group hands in once. The work is checked for AI likelihood, writing and grammar, and every paste is listed. If a checking service is down, the work is still handed in. AI detection is a signal, not proof.
- **Grading.** A suggested grade for each student, which the lecturer can change.
- **Subscriptions.** An institution registers, a super admin approves it, and its college admin buys a monthly plan and invites lecturers. Handing in and the AI check need a plan.
- **Free accounts** get unlimited workspaces with 5 people in each, for writing only.

Nobody chooses a role when signing up:

| Role | How someone gets it |
|---|---|
| Student | Every new account |
| Lecturer | A college admin invites their exact email address |
| College admin | A super admin approves their institution, or appoints them |
| Super admin | Set once with a script (below) |

## Run it on your computer

You need Node.js 22 and Git, plus Java 21 for the emulator tests. There is no database server: Firestore is the only database.

1. **Install.** The website and the backend are separate packages.

   ```bash
   npm install
   cd backend
   npm install
   cd ..
   ```

2. **Settings.** Copy `.env.example` to `.env` and fill it in. [docs/firebase-setup.md](docs/firebase-setup.md) says where each value comes from. Never commit `.env` or a key.

3. **Start** the website and the API in two terminals:

   ```bash
   npm run dev          # http://localhost:3000
   npm run dev:server   # http://localhost:5000/api/health
   ```

After a `git pull`, run the installs again and restart both.

**First super admin.** Sign up, copy your User UID from Firebase console → Authentication, then run this and sign in again:

```bash
node backend/src/auth/set-role.js <your-uid> superAdmin
```

## Checks

```bash
npm run lint
npm test
cd backend
npm run lint
npm test
cd ..
```

These start the Firebase emulators on your computer and never touch the live project:

```bash
npm run test:rules       # who may read and write what
npm run test:stores      # classes, modules, colleges, workspaces, handing in
npm run test:billing
npm run test:auth
npm run test:deadlines
```

## Put it online

The website goes to Firebase Hosting. The API needs its own host. The steps are in [docs/firebase-setup.md](docs/firebase-setup.md#7-deploy).

## Folders

| Folder | What is in it |
|---|---|
| `src/` | The website (React, Vite, Tailwind) |
| `backend/` | The API (Node, Express) |
| `collab/` | Live editing (Hocuspocus + Yjs). The API runs it at `/collab`; `node collab/src/index.js` runs it alone for local work. Only used with the `yjs_enabled` flag |
| `docs/` | How things work |
| `test/`, `e2e/` | Rules tests and browser tests |

## More to read

- [Firebase setup and deployment](docs/firebase-setup.md)
- [Data model](docs/firestore-model.md)
- [Roles and sign-in](docs/auth-contract.md), and the API in `backend/openapi.yaml`
- [How submissions are analysed](docs/analysis.md)
- [Feature flags](docs/feature-flags.md) and [the document editor](docs/editor.md)
- [What is recorded about students](docs/privacy-notice.md)
- [GitHub settings](scripts/github-setup.md)

## Changing the code

Work on a branch `feature/PEER-<n>-<name>` from `develop` and open a pull request. Commits and the title start with `PEER-<n>`. A hook on your computer and the *Push guard* workflow refuse direct pushes to `develop` and `main`.

If you pushed to one of them by mistake, don't force-push: make a branch, run `git revert <sha>` there, and open a pull request.
