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
| `src/editor/images.js` | Picture compression and the size budget. |
| `src/editor/view.js` | The first editor state and the checklist checkbox. |
| `src/editor/editor.css` | Toolbar, menu and content styles. The page layout is in `components/workspace-editor.css`. |
| `src/components/WorkspaceEditor.jsx` | Puts it on the page. Its props and ref handle (`getHTML`, `getText`, `getTabs`, `setContent`, ...) did not change, so `WorkspacePanel` saves, tracks and submits as before. |

## The document screen

Opening a document covers the whole app, like Google Docs: no Peerlytics sidebar or top bar, only the document. **← Close** goes back to the files. Other files (sheets, slides) open as before. From top to bottom:

- **Header:** the app icon, the document's name, its workspace (course code and group number in an assignment), a status pill, **Version history** for lecturers, and **← Close**.
- **Action bar:** the same buttons as before: APA, Word download, Submit, AI check, View report, who is editing, and Share.
- **Toolbar** (below).
- **Tabs**, with `doc_tabs_enabled` and live editing on: each tab shows its number (1, 2, 2.1...), title, a status dot and who else is writing in it. **+ Tab** adds one; the **⋯** menu renames it, adds a sub-tab or deletes it after a confirmation. Double-clicking a title also renames it. Owners per tab come with sections (PEER-32).
- **Status strip:** the state of what is on screen, who else is editing, when it last changed and by whom, and the word count. When saving or syncing has a problem, a banner says what happens to the writer's text, with **Retry now** when that helps.

One status drives the pill, the tab dots and the strip (`src/editor/docStatus.js`), so they never disagree. The most important state wins:

| Colour | Meaning |
|---|---|
| Red | Could not save, or the live editing server refused the document |
| Amber | Unsaved changes, saving, syncing, connecting or offline |
| Blue | Someone else is writing in this tab now |
| Green | Everything is saved |
| Grey | View only (lecturer, locked or submitted) |

Who is in which tab comes from the live editing cursors: each browser publishes its user and tab (`src/editor/useLiveEditors.js`). Without live editing, "currently editing" uses the workspace presence as before.

## What a writer can do

- **Toolbar:** undo and redo, text style (normal text, headings 1 to 3), font size, bold, italic, underline, strikethrough, text colour, highlight colour, alignment (left, centre, right, justified), bulleted, numbered and checklists, quote, link, table, picture and divider. While the cursor is in a table, the toolbar also adds or deletes rows and columns, turns the header row on or off, and deletes the table.
- **"/" menu:** type `/` at the start of a line or after a space, then a word ("head", "table", "todo"...). Arrow keys and Enter choose an item; Escape closes the menu.
- **Typing shortcuts:** `# `, `## `, `### ` for headings, `- ` or `* ` for a bulleted list, `1. ` for a numbered list, `[] ` for a checklist, `> ` for a quote, ```` ``` ```` for code, `---` for a divider.
- **Keys:** Ctrl+B / I / U, Ctrl+Shift+X (strikethrough), Ctrl+K (link), Ctrl+Alt+0 to 3 (text and headings), Ctrl+Shift+7 / 8 / 9 (numbered, bulleted and checklists), Ctrl+Shift+B (quote), Ctrl+Z / Ctrl+Y (undo, redo), Tab and Shift+Tab (indent list items, move between table cells), Shift+Enter (line break).

Comments by students and file attachments are not in the editor yet. Lecturers' inline feedback on submitted work works as before (`src/feedback/`).

## Old documents still open

The schema keeps the node and mark names the TipTap editor used (`paragraph`, `heading`, `bulletList`, `listItem`, `bold`, `highlight`, ...) and the same HTML. So:

- HTML saved in `documents/{fileId}`, versions and reports reads back unchanged. TipTap's checklist HTML (with a `<label>` and a `<div>`) is read too.
- Live documents stored by the collab server (`collabDocs/{name}`) open directly, because y-prosemirror stores node names and our names match.
- `highlight` is still the analysis flag (AI-generated or pasted text) on read-only report views. The writer's own highlighter pen is a separate mark, `marker`.

BlockNote kept its text in separate `bn:*` fragments. That editor was only ever behind a flag that was off in production, so no saved work depends on it.

## Pictures

There is no Firebase Storage, so a picture is stored inside the document as a `data:` URL. When a picture is added, the browser shrinks it to at most 1400 px and re-encodes it as WebP or JPEG until it is under **250 KB**. One document (or one tab) can hold **600 KB** of pictures in total, because the document's HTML and text are saved in one Firestore document, which is limited to 1 MiB. The writer gets a clear message when a picture doesn't fit.

Only PNG, JPEG, GIF and WebP `data:` pictures are accepted, by the editor and by `utils/sanitizeHtml.js`. A picture that points at another website is dropped. It would tell that site the IP address of whoever reads the document. The Word download (`utils/docxExport.js`) still leaves pictures out.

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
- `e2e/visual/live.spec.js`: two students write together, see each other's cursor and who is in a tab, make a tab the other sees, undo only their own text, and the text survives reloads. Run `cd collab && npm ci` once, then `VISUAL_LIVE=true npm run test:visual`.
