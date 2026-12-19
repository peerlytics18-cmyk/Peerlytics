# Peerlytics privacy notice

Peerlytics is a shared writing space for group assignments. To suggest a fair grade for each
member of a group, it records some facts about how each person works. This page says what it
records, what it never records, and who can see it. The same text is shown in the app at
`/privacy` (`src/components/PrivacyNotice.jsx`); change both together.

## What we record

- **Your account:** name, email address, role (student or lecturer), the class or classes you
  joined and, for lecturers, the college that invited you. If you register an institution: its name,
  size and your position there.
- **Pilot tests:** if your institution is trying Peerlytics in a free pilot test, its admin can add
  you by email address. When the pilot is removed, the work in it is deleted, and so are accounts
  made for it. Keep your own copy of anything you need.
- **Time:** how long you spend working in a workspace document.
- **Edits:** how many edits you make, and the saved versions of the document (version history).
- **Saved versions of a section:** copies of the text with who saved it and when, made while you
  write or when you save one with a name, so your group can compare and go back.
- **Comments:** what you write to your group in the margin, with your name and the time.
- **Pastes:** when you paste text into a document: when it happened, how long the pasted text
  was, where it went in the document and the pasted text itself (up to 20,000 characters), so the
  lecturer can see what was pasted.
- **Who wrote which text:** with live editing, which of your editing sessions wrote which part of
  a shared document, when each session started and last changed something, how many characters it
  added and how often it added 200 or more at once. No keys or letters are logged; the text is the
  document itself. When work is handed in, this is saved with it so the lecturer can see who
  actually wrote each paragraph, not only who owned the section.
- **Presence:** which document you have open and when you were last seen, so your group can see
  who is online.
- **Submissions:** the submitted document, its analysis report and the suggested grade.
- **Tasks:** the tasks your group makes (what, for whom, who added it and when, and when the
  person it was given to marked it done). Your share of your own tasks done by the deadline is part
  of the suggested grade.
- **Push notifications (only if you turn them on):** a token for each device you turned them on
  for, with the browser name, so a copy of each notification can be sent there. Turning them off
  deletes the token.

## What we never record

- **Your keystrokes.** We never log which keys you press or what you type letter by letter.
  We only count edits and measure time.
- Anything outside Peerlytics, such as other tabs, apps or your clipboard when you are not
  pasting into a Peerlytics document.

## How the analysis works

When a group submits, the document text is sent to two outside companies: Pangram, which
estimates how likely it is that AI wrote it, and OpenAI, which reviews the writing quality.
Grammar is checked by LanguageTool on our own server. We send only the text, not your name, email
or account, but any name written in the document is part of the text. If the college turns these
services off, Hugging Face and Virtual Writing Tutor are used instead. **AI detection is a
signal, not proof.** The lecturer always sees the details and makes the final grade.
Penalties apply only to the student who caused them, never to the whole group.

## Who can see it

- You see your own data.
- Classmates see your name and which group you are in. Lecturers of your class also see your
  email address.
- Members of your group see the shared documents, version history, comments and who is
  online. Lecturers never see your group's comments.
- Lecturers see a workspace only after it is submitted to them. Before that they see only
  counts for each student (whether they started, writing time, edits and tasks done), and three
  days before the deadline a lecturer is told how many students haven't started.
- You see your grade once your lecturer releases it.
- College administrators manage seats and licences; they do not read your documents.
- Your profile (name and email) can be opened only by you and the Peerlytics super
  administrators. To add you to a workspace, someone types your email and our server finds your
  account; they learn only your name.
- Feedback you send with "Send feedback" is kept with your name, email, role, institution and
  the page you were on, so the Peerlytics team can answer. Only super administrators read it, and
  it is deleted with your account.
- Backups: every night an encrypted copy of the data is kept for 7 days, so it can be put back
  after a mistake. Only the Peerlytics owner holds the key that opens it. Backups don't include
  passwords.

## Your choices

You can change your name (once every 30 days) and password in the app under Settings. We keep
the date of your last name change. If you turn on two-step sign-in, Google Firebase keeps the
secret it shares with your authenticator app; Peerlytics does not store it. Students and lecturers
can delete their own account there too ("Delete my account"), after typing their password again.
That deletes your sign-in, profile, notifications and seat, and takes you out of your class and
your own workspaces. Work you already handed in stays with your group and lecturer, with the
versions and paste events behind its grade, because the grade and the others' work depend on
it; the audit log keeps a line saying you deleted your account. A lecturer who still runs a class
or module asks their college administrator to hand it over first. Administrators ask another
administrator. What can and can't be deleted, and why, is in docs/crud.md.

Settings → Profile → "Download my data" gives you a JSON file with everything we hold about you
(your profile, class, your own counts, tasks and paste events in each workspace, hand-ins, released
grades, notifications and the feedback you sent). Settings → Security → "Sign out on all devices"
ends every sign-in; a tab left open elsewhere can still read for up to an hour.
