# How submissions are analysed

Work is handed in with `POST /api/groups/{id}/submission` or by the deadline job. Both use `backend/src/submissions/write.js`, which reads the text from the live documents (or the saved text of files that never used live editing; see `docs/editor.md`, Handing in), calls `runAnalysis` (`backend/services/analysisProviders.js`) and writes the report. A lecturer can have it checked again once (`POST /api/groups/{id}/recheck`); the first report is kept. The `ai_provider` flag chooses the services:

| What | `openai` | `legacy` (default) |
|---|---|---|
| AI likelihood | Pangram (`pangramService.js`) | Hugging Face (`huggingFaceService.js`) |
| Writing quality and feedback | OpenAI (`openaiWritingService.js`) | not available |
| Grammar | LanguageTool on our own server (`languageToolService.js`) | Virtual Writing Tutor (`vwtService.js`) |

## Who gets it

Work handed in from workspaces made under an institution's semester subscription (`groups/{id}.collegeId`). When the subscription has ended, is suspended or its words are used up, the work is still submitted, without calling any paid service, and the lecturer grades by hand. A free workspace can't submit.

A semester subscription has a **word pool** (PEER-73): the number of students paid for × the plan's words per student, plus any extra words bought. Each hand-in uses the words sent to the paid services × 2 (the AI detector and the writing analysis), never more than `ANALYSIS_MAX_WORDS` per service. The words are reserved in a transaction before the services are called (`backend/src/billing/meter.js`), settled with the words really sent, and released when nothing answered; a reservation left behind by a crash is released by the hourly job after 15 minutes. When too few words are left, the work is handed in without the AI part and the report says why. Usage per month, lecturer and module is kept in `usage/{collegeId}/months/{yyyy-mm}`, which the college admin sees under Usage.

When the pool has words for one service but not both, only the writing analysis (OpenAI) runs, the AI detector is skipped and the report says the words were nearly used up (PEER-74).

**Costs (PEER-74).** Every analysis that billed something writes a write-once `aiUsage` record with the Pangram words and OpenAI tokens and their cost in US dollars and ngultrum, at the prices and dated exchange rate a super admin entered on the AI costs screen. No prices: the record has no cost, and nothing is guessed. Before any paid call, the month's spending (`aiSpend/{yyyy-mm}`) is compared with the monthly limit; at the limit the work is handed in without the AI check (`SPEND_CAP`) until next month or until the limit is raised.

There are no paid checks of a single document any more; they were removed in PEER-73.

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
