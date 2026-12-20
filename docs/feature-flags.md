# Feature flags

Step 4.2 · Owner: Kezang

Every advanced feature sits behind a flag in **Firebase Remote Config**. If a flag is off, or Remote Config can't be reached, the feature is hidden and the app behaves as it did before that feature existed.

## Flags

| Flag | Type | Default | Owner (step) | Off means |
|---|---|---|---|---|
| `ai_provider` | `openai` \| `legacy` | `legacy` | Sonam (2.4) | `legacy`: Hugging Face + Virtual Writing Tutor analyse submissions. `openai`: Pangram, OpenAI and LanguageTool. See [analysis.md](analysis.md) |
| `ai_detection_enabled` | boolean | `true` | Sonam (2.4) | AI-likelihood detection is skipped; the report says it is unavailable |
| `ai_checks_available` | boolean | `false` | Billing | No AI check runs, none is counted against a plan, and the paid check of a document can't be bought. The app shows "AI checking is not available right now". Turn it on once the AI services have credit |
| `yjs_enabled` | boolean | `false` | Kezang (2.2) | The old Firestore document sync; no collab server connection |
| `doc_tabs_enabled` | boolean | `false` | Kezang (2.3), Ngawang (3.9) | One document body, no sections. On: each document is split into sections with owners (PEER-32, `docs/editor.md`). Also off when `yjs_enabled` is off. Once documents have sections, turning it off again shows the old whole-file copy |
| `offline_enabled` | boolean | `false` | Kezang (3.2) | No local copy on the device and no offline badge. Also off when `yjs_enabled` is off |
| `push_enabled` | boolean | `false` | Sangay (3.8) | No push permission prompt; in-app and email notifications only. On: Profile settings offers push per device (needs `VITE_FIREBASE_VAPID_KEY`), and the API sends a copy of each new notice (`backend/src/notifications/push.js`). |
| `mfa_enabled` | boolean | `false` | Sangay | Settings says two-step sign-in is not available yet. On: people can add an authenticator app (PEER-45). Do `docs/firebase-setup.md` "Two-step sign-in" first. Anyone who already set it up is asked for a code either way |
| `tour_enabled` | boolean | `false` | PEER-57 | No tour. On: a short, skippable tour the first time someone signs in with each role; it is marked seen on their profile (`toursSeen`), and Settings → Appearance shows it again. PEER-64: students and lecturers whose account was made from 19 Dec 2026 get an animated welcome, a spotlight tour over the real menus, a getting-started list instead (`src/onboarding/`, `users/{uid}.onboarding`); admins keep the card tour. PEER-69: the editor walkthrough (every tool in the document screen), offered once to every student when they first open a document and started any time with **Editor tour**. PEER-70: a practice page where nothing is saved or tracked. PEER-71: the welcome tour once for older accounts too, a **?** help menu with a tour of each screen, and the lecturer's marking tour |
| `csv_invite_enabled` | boolean | `false` | Kezang (3.6) | No CSV upload; invites are one by one. On: a pilot's admin adds up to 100 students from a CSV file or pasted list (PEER-54) |
| `docx_export_enabled` | boolean | `false` | Ngawang (4.4) | Off: no Download menu, and no Merge & Preview on documents without sections. On: the Download menu (Word, PDF, Print); Word files keep pictures, PDF comes from the browser's print window (PEER-33, PEER-68) |
| `licensing_enabled` | boolean | `false` | Tshewang (3.10) | No **Colleges and licences** tab and no `/api/admin/colleges` routes (404 `FEATURE_DISABLED`). When on, licences are recorded but limits are not enforced yet |
| `peer_eval_enabled` | boolean | `false` | Sonam (3.7) | No peer evaluation form |
| `course_dashboard_enabled` | boolean | `false` | Ngawang (4.8) | No course dashboard or comparison |
| `dzongkha_enabled` | boolean | `false` | Ngawang (UI) | English interface only |

The defaults are kept in three places that tests check against each other:

- `remoteconfig.template.json`
- `src/flags/flags.js`
- `backend/src/flags/index.js`

To add a flag, add it to all three, add a row here, and run `npm test` and `cd backend && npm test`.

## Using a flag

Frontend (anywhere under `<FlagsProvider>`, which wraps the app in `src/App.jsx`):

```jsx
import { useFlag } from '../flags/FlagsProvider';

const yjsEnabled = useFlag('yjs_enabled');
if (!yjsEnabled) return <OldEditor />;
```

Backend:

```js
import { getFlag } from '../src/flags/index.js';

if (await getFlag('ai_detection_enabled')) { /* ... */ }
```

`useFlag` and `getFlag` throw on a misspelt name, so a typo fails in tests instead of silently hiding a feature.

## Where values come from

| Side | Order (first wins) | Refresh |
|---|---|---|
| Frontend | `VITE_FLAG_<NAME>` in `.env` (local development only), then Remote Config, then default | Fetched on load, cached on the device for 10 minutes |
| Backend | `FLAG_<NAME>` env var, then Remote Config server template (Admin SDK), then default | Cached for 1 minute; if a fetch fails, the last good values stay in use |

There are also two dependency rules: `doc_tabs_enabled` and `offline_enabled` are forced off whenever `yjs_enabled` is off.

## Changing a flag

1. Firebase console → Remote Config → edit the parameter → **Publish changes**. Clients pick it up within 10 minutes and the backend within a minute.
2. Run `firebase deploy --only remoteconfig` only to create the parameters for the first time (it uploads `remoteconfig.template.json`). After that, manage values in the console. A later deploy would overwrite them with the defaults.
3. To roll back a feature, switch its flag off. You don't need a redeploy.
