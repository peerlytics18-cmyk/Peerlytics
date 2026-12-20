# The document editor

Since PEER-31, documents are written in our own editor, built directly on [ProseMirror](https://prosemirror.net/). It replaced TipTap and BlockNote. There is no feature flag: every document opens in it, for students and lecturers, editable or read-only.

## Where the code is

| File | What it does |
|---|---|
| `src/editor/schema.js` | The document schema: which blocks and text styles exist, and how they are read from and written to HTML. Also the checks for colours, sizes, links and pictures. |
| `src/editor/html.js` | HTML to document and back, and the plain text used for counts and analysis. |
| `src/editor/commands.js` | Every editing action (bold, headings, lists, alignment, colour, links, tables, pictures, checklist ticks, analysis flags). Each one is a plain ProseMirror command. |
| `src/editor/plugins.js` | Keyboard shortcuts, typing shortcuts, undo history, placeholder, inline feedback highlights, the slash menu, and live editing (y-prosemirror). |
| `src/editor/slash.js`, `SlashMenu.jsx` | The "/" menu. |
| `src/editor/EditorToolbar.jsx`, `icons.jsx` | The toolbar. |
| `src/editor/blockStyle.js` | The fonts, spacing, indents and page breaks on offer, and the CSS they are saved as. The server uses it too, so both write the same HTML and nothing else gets through. |
| `src/utils/pageSetup.js`, `src/editor/PageSetupDialog.jsx`, `PageFrame.jsx` | Paper, margins, header, footer and page numbers. |
| `src/editor/find.js`, `FindBar.jsx`, `Outline.jsx` | Find and replace, and the list of headings beside the text. |
| `src/editor/finish.js` | What is added to the finished document: cover page, contents, picture numbers. Used by the preview, printing and Word. |
| `src/utils/citations.js` | Sources, footnotes and equations: the links used in the text, cleaning what is stored, and APA 7 entries. The server uses it too. |
| `src/editor/refs.js`, `RefDialogs.jsx`, `math.js` | Citations, footnotes and equations in the editor, their boxes, and drawing LaTeX with Temml (loaded only when needed). |
| `src/editor/images.js` | Picture compression and the size budget. |
| `src/editor/view.js` | The first editor state and the checklist checkbox. |
| `src/editor/editor.css` | Toolbar, menu and content styles. The page layout is in `components/workspace-editor.css`. |
| `src/components/WorkspaceEditor.jsx` | Puts it on the page. Its props and ref handle (`getHTML`, `getText`, `setContent`, ...) did not change, so `WorkspacePanel` saves, tracks and submits as before. |

## The document screen

Opening a document covers the whole app, like Google Docs: no Peerlytics sidebar or top bar, only the document. **← Close** goes back to the files. Other files (sheets, slides) open as before. From top to bottom:

- **Header:** the Peerlytics logo, the document's name, its workspace (course code and group number in an assignment), a status pill, **Version history** for lecturers, a light/dark button, and **← Close**. The file's owner can click the name to rename it.
- **Action bar:** the same buttons as before: APA, Word download, Submit, AI check, View report, who is editing, and Share.
- **Toolbar** (below).
- **Sections** (tabs), with `doc_tabs_enabled` and live editing on: each section shows its number (1, 2, 2.1...), title, a status dot, its owner's initials, a lock when you can only read it, and who else is writing in it. **+ Section** adds one, owned by you. See "Sections and owners" below.
- **Status strip:** the state of what is on screen, who else is editing, when it last changed and by whom, and the word count. When saving or syncing has a problem, a banner says what happens to the writer's text, with **Retry now** when that helps.

One status drives the pill, the tab dots and the strip (`src/editor/docStatus.js`), so they never disagree. The most important state wins:

| Colour | Meaning |
|---|---|
| Red | Could not save, or the live editing server refused the document |
| Amber | Unsaved changes, saving, syncing, connecting or offline |
| Blue | Someone else is writing in this section now |
| Green | Everything is saved |
| Grey | View only (lecturer, locked or submitted) |

Who is in which section comes from the live editing cursors: each browser publishes its user only in the section it has on screen (`src/editor/useLiveEditors.js`). Without live editing, "currently editing" uses the workspace presence as before.

The dot on each section tab is its status, set by its owner: grey *Not started*, blue *Writing*, amber *Needs review*, green *Done*. It turns red on the section on screen when saving fails.

## Sections and owners (PEER-32)

With `doc_tabs_enabled` on, a document is split into sections. Who owns a section is kept in Firestore, `groups/{g}/files/{f}/sections/{id}`, never in the shared document, so nobody can make themselves the owner by editing text. Only the backend writes sections (`backend/src/sections`, rules deny clients), and the collab server reads them.

| Who | Can |
|---|---|
| Any student in the group | read every section; write in a section nobody owns; add a section (and own it); claim a section nobody owns |
| A section's owner | write in it; rename, move, delete it; set its status; hand it over to another member; release it (then anyone writes); choose editors |
| An editor the owner chose | write in it, nothing else |
| A lecturer | read, after a submission |
| Everyone, after the deadline, a submission or the lock | read only |

**How it is enforced.** Each section's text is its own live document, `group:<g>:file:<f>:section:<id>`. When someone connects, `collab/src/server.js` reads the section and lets only its owner and editors (or anyone, while nobody owns it) write; the others' changes are dropped. While a section is open the server watches its Firestore record, so a handover takes effect at once. The editor also opens the section again with a fresh copy when your access changes (`src/collab/useSectionDocs.js`): Yjs ties every later change of a copy to the earlier ones, so a copy holding refused changes could never sync again.

**The backend calls** (`backend/src/sections/routes.js`, bodies checked with Zod): `POST /api/groups/:g/files/:f/sections/init`, `POST …/sections` `{ title, parentId? }`, `PATCH …/sections/:id` `{ title?, status?, move?: { parentId, index }, ownerId?, editorIds? }` and `DELETE …/sections/:id`. Every change records `updatedBy` and `updatedAt`. Deleting needs the say of every owner in the sub-tree and keeps at least one section.

**Documents written before sections.** The first time a document is opened with sections, the backend makes its section list: its old tabs (they lived inside the whole-file live document), or one section, *Section 1*. Nobody owns them. The collab server copies each old tab's text into its section's new live document once and stores it at once, so every browser gets the same copy. A file that never had live text gets its saved HTML in *Section 1* through the one-time seed, as before. After that the whole-file live document is kept, read-only, as the old copy.

**Saving and submitting.** The browser joins every section, with its title as a heading, into `documents/{fileId}` (`src/collab/sectionsExport.js`), in the same format tabs used, so reports and feedback anchors still match. Nothing is saved until every section has loaded, so a half-loaded document never overwrites the saved one. The saved copy is only for reading and for files without live editing: what is handed in is built on the server (below).

## Merge & Preview and export (PEER-33)

**Write | Merge & Preview** in the action bar switches the document screen (with sections, or with `docx_export_enabled`). The preview is the whole document as one read-only page: every section in order with its title, exactly the merged text that is saved and submitted (`src/collab/sectionsExport.js`), shown only through `utils/sanitizeHtml.js`. It follows everyone's changes while it is open. With sections, a side panel lists them with owner, status and words (click to jump), and **Before you submit** names sections that are empty, not marked Done, or have no owner (`src/editor/previewSummary.js`).

With `docx_export_enabled` (PEER-68), the document bar and the preview have one **Download** menu (`src/editor/DownloadMenu.jsx`, `exportDocument.js`): *Word document (.docx)*, *PDF document (.pdf)* and *Print*, always for the whole merged document with its page setup. The first time someone picks PDF, a short card shows what to choose in the print window ("Destination: Save as PDF"); "Don't show this again" is kept in this browser (`peerlytics.pdfHelpSeen`). The PDF's suggested file name is the document's name.

- **Word** keeps pictures. The editor stores them as WebP data URLs, which Word can't open, so `utils/docxImages.js` draws each on a canvas and saves it as PNG (JPEG stays JPEG) before `utils/docxExport.js` builds the file. Pictures wider than the page are scaled to it. A picture that can't be read is left out; the rest still downloads.
- **PDF** and **Print** build the document on its own A4 page in a hidden frame (`utils/printDocument.js`) and opens the browser's print dialog, where *Save as PDF* makes a real PDF with selectable text. No PDF library is shipped.

## Dark mode, renaming and reloading (PEER-35)

- **Dark mode.** The sun/moon button in the header, the header button on the dashboard and Profile settings all set the same choice (`light`, `dark` or `system`, `src/utils/theme.js`, `src/hooks/useThemePreference.js`). It is kept in the browser and in `users/{uid}.theme`, so it follows the person to another device. The editor's dark colours are in `src/editor/doc-dark.css`, all under `.pe-shell.pe-dark`; the page itself turns dark too.
- **Owners.** A new file or folder records who made it (`ownerId`). Only the owner sees Rename and Delete, and `firestore.rules` refuses anyone else; autosave never writes the name or the owner (`src/utils/ownership.js`). A workspace's owner can rename or delete it from the dashboard or the workspace settings, except an assignment's group, which the lecturer's module decides.
- **Reloading.** The address keeps the workspace and the open document (`/dashboard?ws=<id>&file=<id>`, `src/utils/dashboardLocation.js`), so reloading opens the same document again. Ids that don't look like ids, or a workspace you can't open, fall back to the dashboard.

## Handing in (PEER-34)

What is handed in is built on the server from the live documents, never taken from the browser:

1. **Freeze.** `backend/src/submissions/write.js` asks the collab server to freeze the file (`freezeFile` in `collab/src/server.js`). Every open connection to the file and its sections turns read-only, people who connect meanwhile too, so the text read is the text handed in.
2. **Read.** `backend/src/submissions/liveContent.js` reads each section's live document (from memory while it is open, else `collabDocs`) in outline order, and turns it into HTML and text with `src/collab/yjsHtml.js`. That converter needs no ProseMirror or DOM; `src/collab/yjsHtml.test.js` feeds every node and mark through it and through the editor's own serializer and requires the same output. A section never opened since sections came is read from its old tab in the whole-file document. The parts are joined with their titles by `src/collab/joinSections.js`, the same code the browser uses, so Merge & Preview shows exactly what is handed in. A file that never used live editing is read from `documents/{fileId}`, as before.
3. **Snapshot.** The report and every submission keep the text (`documentContent`) and each section's title, owner, editors, status and word count as they were (`sections`). Section lists sent by the browser are ignored.
4. **Seal or thaw.** Handed in: the connections stay read-only for good. Refused (for example too little text): everyone gets their own access back, and the server asks each editor for the edits it refused meanwhile (a Yjs sync step 1), so nothing typed during the freeze is lost.

The deadline job uses the same `write.js`. When live editing runs in another process, the API reads `collabDocs` and cannot freeze; that server still closes the file once `files/{id}.submitted` is set or the deadline passes.

## Who wrote what (PEER-40)

Every piece of text in a live document keeps the Yjs client id of the editor session that typed it. A browser can choose any client id, so on its own that proves nothing. The collab server knows which signed-in account sent each change, so it records per document which account wrote with which client id (`collab/src/authors.js`, stored in `collabAuthors/{name}` with the document):

- `from` / `to`: the first and last change from that session; `chars`: characters it inserted (kept or later deleted); `bulk`: changes that inserted 200 or more characters at once.
- A client id sent by a second account is **disputed**: its text is credited to nobody, so nobody can make text look like someone else's.
- The one-time copy of older text (seeding) is announced by the browser just before it is sent (`announceSeed` in `src/collab/liveDoc.js`), and only the browser that was asked can announce it, once. That text is credited to nobody ("copied in").
- Text written before PEER-40 has no record and shows as "not recorded".

At hand-in, `backend/src/submissions/liveContent.js` walks each section's text with `src/collab/authorship.js` and freezes `authorship` on the report and the submissions: the authors (with names), and per text block of the submitted HTML (`p`, `h1`-`h6`, `pre`, in order, section titles included) its runs `[author, length, ...]`, when it was written and who started it. Folders have none.

Lecturers open it with **Who wrote what** on the AI Report screen (`src/review/ContributionReview.jsx`): the whole submitted document, **Highlight by student** to colour each run by its writer (fixed colours from the validated palette, with an underline, so colour is never the only cue), the share of the text per student, per section (owner and who actually wrote it) and per writing session. Clicking or pressing Enter on a paragraph shows its section and owner, who wrote how much, who started it, who else wrote in it, when, and the pastes recorded in it. A paragraph whose text doesn't match the record is left uncoloured and counted. The view says that owning a section is not writing it, and that the numbers are evidence, not a grade.

## Live editing inside the API

On Render the API serves live editing itself at `/collab` (`backend/src/collab/attach.js`): the same Hocuspocus server and checks as `collab/src`, on the API's HTTP server and Firebase Admin SDK. Other WebSocket paths are refused. Without Admin credentials, with `COLLAB_ENABLED=false`, or when `collab/`'s packages are missing, live editing is off with one log line and the website keeps the old Firestore sync. On shutdown every open document is stored first. `node collab/src/index.js` still runs it alone on `COLLAB_PORT` for local work.

## What a writer can do

- **Toolbar:** undo and redo, text style (normal text, headings 1 to 3), font, font size, bold, italic, underline, strikethrough, text colour, highlight colour, alignment (left, centre, right, justified), line spacing and space before and after a paragraph, indent, start on a new page, find and replace, outline, page setup, bulleted, numbered and checklists, quote, link, citation, footnote, equation, table, picture and divider. While the cursor is in a table, the toolbar also adds or deletes rows and columns, turns the header row on or off, and deletes the table. With a picture selected it sets the width (25, 50, 75 or 100%), the side and a caption.
- **"/" menu:** type `/` at the start of a line or after a space, then a word ("head", "table", "todo"...). Arrow keys and Enter choose an item; Escape closes the menu.
- **Typing shortcuts:** `# `, `## `, `### ` for headings, `- ` or `* ` for a bulleted list, `1. ` for a numbered list, `[] ` for a checklist, `> ` for a quote, ```` ``` ```` for code, `---` for a divider.
- **Keys:** Ctrl+B / I / U, Ctrl+Shift+X (strikethrough), Ctrl+K (link), Ctrl+F (find and replace), Ctrl+Alt+0 to 3 (text and headings), Ctrl+Shift+7 / 8 / 9 (numbered, bulleted and checklists), Ctrl+Shift+B (quote), Ctrl+[ and Ctrl+] (indent), Ctrl+Shift+Enter (start on a new page), Ctrl+Z / Ctrl+Y (undo, redo), Tab and Shift+Tab (indent list items, move between table cells), Shift+Enter (line break).

File attachments are not in the editor yet. Lecturers' inline feedback on submitted work works as before (`src/feedback/`).

## Page setup (PEER-47)

**Page setup** in the toolbar sets the paper (A4, Letter, A5, upright or sideways), the margins (presets, or 1 to 5 cm a side), a header and a footer, and page numbers (top or bottom, four styles, optionally not on the first page). It belongs to the whole document and everyone in the group, is kept on `groups/{g}/files/{f}.pageSetup` (`savePageSetup`; autosave never writes it), and can be changed until the work is handed in. Whatever is stored goes through `normalizePageSetup()` before it is used.

- **On screen** the text is one long column: dashed lines show where pages end, the header is at the top and the footer at the bottom, and a page number shows as `#`. The real page breaks can differ by a line or so.
- **Word** gets real headers, footers, page number fields, paper and margins (`utils/docxExport.js`).
- **Print / Save as PDF** uses CSS page boxes (`pageCss()`). Chrome and Edge 131 and later print the header, footer and numbers; other browsers print the paper and margins without them.
- The header and footer are not part of the text: they are not counted, checked for AI, or used for a grade.

"Start on a new page" is a setting of the paragraph (`data-page-break`), not a separate block, so older copies of the app keep the text. Enter keeps a paragraph's spacing and indent but not its page break; Backspace at its start takes the break off.

## APA, cover, contents, pictures and find (PEER-48)

- **APA** in the action bar sets APA 7 for a student paper on the whole document, for everyone: Times New Roman 12, double spacing, first-line indents, normal margins, APA headings and the page number top right. Pressing it again goes back. It is `pageSetup.style`.
- **Cover page** and **table of contents** are in Page setup (`pageSetup.cover`, `pageSetup.toc`). They show in Merge & Preview, Word and the PDF, not while writing. The contents come from headings 1 to 3. Word works out the page numbers and may ask to update the fields when the file opens; the preview and PDF have no page numbers in the contents.
- **Pictures** have a width, a side and a caption, kept as attributes of the picture (`data-width`, `data-align`, `data-caption`). Captions show as "Figure #" while writing, because a section doesn't know the pictures before it; the preview, Word and the PDF number them through the whole document.
- **Find and replace** works in the section on screen. A replacement is a tool's change, so it is never recorded as a paste.
- The cover, contents and captions are not part of the text: they are not counted, checked for AI, or used for a grade.

## Citations, footnotes and equations (PEER-49)

In the text all three are ordinary links to a place inside the document: `#cite-<id>` (or `#cite-<id>+<id>`), `#fn-<id>` around a `*`, and `#eq-<id>` around the equation's LaTeX text. No new mark or node was added, so a tab with an older version keeps them. What they point at is on the file, one field each (`groups/{g}/files/{f}.sources.{id}` and `.notes.{id}`, `saveRef`), so two members adding one at once don't clash; autosave never writes them, and everything is read through `normalizeRefs()`.

- **Citations.** The group shares one list of sources (article, book, chapter, web page, report). Citing puts the APA 7 text in the document, in brackets or as part of the sentence, with a page. Only cited sources are listed, sorted, under *References* at the end. Correcting a source also corrects its citations in the section on screen; the writer is told to check other sections. Deleting a source leaves its citations as plain words.
- **Footnotes** show as `*` while writing, because a section doesn't know the notes before it. They are numbered in Merge & Preview and the PDF (listed under *Notes*), and are real footnotes in Word.
- **Equations** are drawn as MathML by the browser. In Word they are real equations (`utils/docxMath.js`); anything Word's objects there don't cover, such as a matrix, stays as LaTeX text. Backspace takes a whole footnote or equation.
- **Reference style (PEER-57).** Page setup chooses APA 7 (the default), Harvard or IEEE (`pageSetup.citeStyle`, `utils/citations.js` `referencePartsIn`, `citeTextIn`). Merge & Preview, the Word file and the PDF write every citation again from its sources in that style (`finish.js`), keeping whether it reads as part of the sentence and its page; IEEE numbers sources in the order they are first cited and lists them in that order. Changing the style also rewrites the citations in the section on screen (`restyleCites`), and an IEEE citation put in earlier renumbers that section. Only the browser that changed it rewrites, so two members never write the same change at once.
- **Handing in.** The report and submissions keep the sources and notes the text uses, and the style (`references`, at most about 120,000 characters). *View submitted file* shows them finished (`src/review/SubmittedText.jsx`). They are not counted as words, checked for AI or graded; the citation's own words and an equation's LaTeX are part of the text and are.

## Comments, versions and the word goal (PEER-50)

**Comments** (action bar) are the group's own notes. A student selects words in any section, also one they can't write in, writes a comment, tags members with `@Name`, answers, and marks a thread solved. They are in `groups/{g}/files/{f}/comments`, written only by `backend/src/comments` (`POST …/comments`, `PATCH` and `DELETE …/comments/:id`), so the author and time are real. Tagged members, and everyone else in a thread when someone answers, get a notification. Only the author changes or deletes a comment; a reply opens a solved thread again. Nobody writes after the deadline or hand-in. **Lecturers never see them**, also not after hand-in. A comment finds its words by the quote (`src/feedback/anchors.js`); when the words were changed the thread stays and says so.

**Versions** (action bar) are copies of the section on screen, in `groups/{g}/files/{f}/snapshots`. The writer's browser keeps one before its first change, every 10 minutes while writing and on leaving the section, and one whenever the writer saves it with a name. The id is a hash of the content, so the same text is kept once; pictures are kept once each in `snapshotImages` and checked against their hash. Nobody can change or delete one (`firestore.rules`). Lecturers' *Version history* (`versions`, plain text per edit) is separate and unchanged.

- **Compare** shows the words added and removed since that version (`src/versions/textDiff.js`), underlined and struck through as well as coloured.
- **Restore** needs the right to write in the section and a connection. It first keeps the text as it is now, then replaces only the paragraphs that differ (`src/versions/restore.js`). It is not recorded as a paste. The browser tells the collab server which Yjs clocks it put in (`announceRestored`, `restored` in `collab/src/authors.js`); that text is credited to nobody and shows as "Put back from an earlier version" in *Who wrote what*. A browser can only give up its own credit this way. Undoing a restore counts as that person's own change.

**Word goal.** A lecturer may give an assignment a range of words (`assignments.wordGoal`, copied to each group as `wordGoal`). The line under the toolbar and Merge & Preview show "950 of 1,000 to 1,500 words (50 to go)" for the whole document. It is guidance: it never blocks handing in and is not part of the grade.

## Old documents still open

The schema keeps the node and mark names the TipTap editor used (`paragraph`, `heading`, `bulletList`, `listItem`, `bold`, `highlight`, ...) and the same HTML. So:

- HTML saved in `documents/{fileId}`, versions and reports reads back unchanged. TipTap's checklist HTML (with a `<label>` and a `<div>`) is read too.
- Live documents stored by the collab server (`collabDocs/{name}`) open directly, because y-prosemirror stores node names and our names match.
- `highlight` is still the analysis flag (AI-generated or pasted text) on read-only report views. The writer's own highlighter pen is a separate mark, `marker`.

BlockNote kept its text in separate `bn:*` fragments. That editor was only ever behind a flag that was off in production, so no saved work depends on it.

## Pictures

There is no Firebase Storage, so a picture is stored inside the document as a `data:` URL. When a picture is added, the browser shrinks it to at most 1400 px and re-encodes it as WebP or JPEG until it is under **250 KB**. One document (or one tab) can hold **600 KB** of pictures in total, because the document's HTML and text are saved in one Firestore document, which is limited to 1 MiB. The writer gets a clear message when a picture doesn't fit.

Only PNG, JPEG, GIF and WebP `data:` pictures are accepted, by the editor and by `utils/sanitizeHtml.js`. A picture that points at another website is dropped. It would tell that site the IP address of whoever reads the document.

## Live editing

With `yjs_enabled` on, `WorkspaceEditor` gets the live document from `useCollab` and the editor uses y-prosemirror on the tab's fragment (`default`, or `tab:<id>` with document tabs):

- Each student's undo and redo only covers their own changes (Yjs undo manager).
- Other members' cursors and selections show in their colour with their name.
- Changes that arrive from other members, and the one-time copy of old text into a new live document, are never counted as this student's typing, edits or pastes.

## Tracking

Nothing changed: pastes are reported with the real clipboard text, typing start and stop drive writing time and edit counts, and only time, counts, paste events and versions are recorded (see `privacy-notice.md`).

## Tests

- `src/editor/docStatus.test.js`: which state wins, live and classic saving, refusals, offline, and who is in which tab.
- `src/editor/editor.test.js`: HTML round trips (including old TipTap HTML), unsafe values dropped, every command, the slash menu, the picture budget, undo, and a Yjs fragment with the old node names.
- `src/utils/sanitizeHtml.test.js`: inline pictures kept, other pictures dropped.
- `e2e/visual/editor.spec.js` (emulators): formatting, the "/" menu, a table and a checklist are saved and come back after a reload.
- `e2e/visual/live.spec.js`: two students write together, see each other's cursor and who is in a section, add a section the other sees but can't write in, undo only their own text, and the text survives reloads.
- Sections: `src/utils/sections.test.js` (who may do what, the outline), `src/collab/sectionsExport.test.js`, `backend/src/sections/*.test.js` (routes, old tabs; the store in `npm run test:stores`), the sections test in `test/firestore.rules.test.js`, and the section tests in `collab/src/server.test.js` (owner-only writing, a handover mid-session, the deadline, copying old tab text).
- Comments, versions and the word goal: `src/utils/comments.test.js`, `src/utils/wordGoal.test.js`, `src/versions/*.test.js`, `backend/src/comments/*`, the PEER-50 tests in `test/firestore.rules.test.js` and `collab/src/server.test.js`, and `e2e/visual/versions.spec.js` (two students).
- Handing in: `src/collab/yjsHtml.test.js` (the converter matches the editor), `backend/src/submissions/liveContent.test.js`, the freeze tests at the end of `collab/src/server.test.js`, the live-text tests in `backend/src/submissions/store.emulator.itest.js` (`npm run test:stores`) and the deadline one in `npm run test:deadlines`. Run `cd collab && npm ci` once, then `VISUAL_LIVE=true npm run test:visual`.
