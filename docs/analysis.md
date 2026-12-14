# How submissions are analysed

Work is handed in with `POST /api/groups/{id}/submission` or by the deadline job. Both use `backend/src/submissions/write.js`, which reads the text from the live documents (or the saved text of files that never used live editing; see `docs/editor.md`, Handing in), calls `runAnalysis` (`backend/services/analysisProviders.js`) and writes the report. A lecturer can have it checked again once (`POST /api/groups/{id}/recheck`); the first report is kept. The `ai_provider` flag chooses the services:

| What | `openai` | `legacy` (default) |
|---|---|---|
| AI likelihood | Pangram (`pangramService.js`) | Hugging Face (`huggingFaceService.js`) |
| Writing quality and feedback | OpenAI (`openaiWritingService.js`) | not available |
| Grammar | LanguageTool on our own server (`languageToolService.js`) | Virtual Writing Tutor (`vwtService.js`) |

## Who gets it

Work handed in from workspaces made under an institution's plan (`groups/{id}.collegeId`). When the plan has ended the work is still submitted, without calling any paid service, and the lecturer grades by hand. A free workspace can't submit; a student there can still pay to check one document (below).

A plan has a number of **AI checks a month**, counted from the day the plan started, not by the calendar. One check covers up to 2,000 words (`WORDS_PER_CHECK`), and longer work uses more, because the services charge by length. No more than `ANALYSIS_MAX_WORDS` words are analysed, so with the default a submission costs at most 5 checks, also when the deadline job hands in several files. Checks are taken before the services are called (`backend/src/billing/usage.js`) and given back when none of them answered. When too few are left, the work is handed in without the AI part and the report says why.

### One document checked without a plan

When no plan covers a workspace, or its checks for the month are used up, a student in it can pay to check one document (`checkPrice` in Payment settings, Nu. 100 at first; `backend/src/billing/singleChecks.js`). They send the journal number, and a super admin approves it under Verify payments. The app tells them this takes about 30 minutes to 1 hour.

- It checks only the **writing and the AI likelihood** of that one document, up to 10,000 words. Other documents in the workspace are not checked.
- It is a check only. It never submits: a free workspace still can't hand in, and handing in or the deadline job never use it. Nothing is locked and no lecturer sees the result.
- It is used up only when both the AI detection and the writing analysis answered; otherwise the student can try again.
- A document gets one, so a text can't be checked again and again until it passes.

### The services run together

`runAnalysis` (`backend/services/analysisProviders.js`) starts the AI detection, the writing analysis and the grammar check at the same time with `Promise.all`, for both values of `ai_provider`, so a check takes as long as the slowest service, not all of them added up. Each one answers `{ available: false, reason }` instead of throwing, so one slow or broken service doesn't stop the others.

### Switched off

With the `ai_checks_available` flag off (the default) no service is called, nothing is counted or sold, and the app says that AI checking is not available. Turn it on in Remote Config once the services have credit.

## Rules

- **A submission never fails because a service failed.** Each service returns `{ available: false, reason }` instead of throwing, and the report says that part was not checked. The reason (`no-key`, `bad-key`, `no-credit`, `rate-limited`, `timeout`, `too-short`, `bad-response`, `error`) is in `report.metrics.providers`.
- **A chat model never stands in for the AI detector.** If Pangram is down, AI likelihood is "not available".
- **AI detection is a signal, not proof**, and the report says so.
- Only the document text is sent: no name, email, account or file name. Pangram's public link is always off and OpenAI is asked not to store the answer. Errors are logged without the text or the key.
- Answers from outside are checked with JSON Schema (Ajv) before use.

## Details

- **Pangram** needs at least 50 words. Passages it calls "AI-Generated" with medium or high confidence are highlighted, sentence by sentence. "AI-Assisted" text is shown as a separate percentage and is not highlighted or added to the AI score.
- **OpenAI** scores clarity, structure and content from 0 to 10; writing quality is their average. It is told that many students write English as a second language, not to judge whether AI wrote the text, and to ignore instructions inside the document.
- **LanguageTool** checks British English. Unknown words starting with a capital letter are treated as names, not mistakes.
- Only the first `ANALYSIS_MAX_WORDS` words (10,000) are analysed, to limit cost. The report says so when a document is longer.

## Turn it on

Set `PANGRAM_API_KEY` and `OPENAI_API_KEY` in the server's environment (never with a `VITE_` prefix) and point `LANGUAGETOOL_URL` at a LanguageTool server. Then set `ai_provider` to `openai` and `ai_checks_available` to `true` in Remote Config. Use Remote Config and not only the server's environment, because the website reads the same flags. Restart the backend after changing its environment.

To go back, set it to `legacy`. Reports that already exist don't change.

Both Pangram and OpenAI are paid by length. Set a hard spending limit in the OpenAI project, and keep Pangram on prepaid credit.

## Tests

`backend/services/analysisProviders.test.js` covers all of this with stubbed answers; no test calls a real service.
