// PEER-64: the first-time demo for students and lecturers (tour_enabled). Pure helpers only, so
// they run under `node --test`: who gets it, the spotlight steps, the getting-started checklist
// built from the person's real data, the editor walkthrough (PEER-69) and where the step card goes.
// College and super admins keep the plain card tour in src/tour/ (FirstTour.jsx).

/** Accounts made from this day get the demo by themselves; older ones open it from Settings. */
export const ONBOARDING_SINCE = Date.parse('2026-12-19T00:00:00Z');
export const ONBOARDING_ROLES = ['student', 'lecturer'];

/** Whether the account was made on or after ONBOARDING_SINCE (Firebase Auth's creation time). */
export const isNewAccount = (createdAtMs, since = ONBOARDING_SINCE) =>
  Number.isFinite(createdAtMs) && createdAtMs >= since;

/** The demo runs only for students and lecturers with the flag on. */
export const hasOnboarding = ({ enabled, role }) => enabled === true && ONBOARDING_ROLES.includes(role);

/** What the welcome screen lists for each role, in order. */
export const WELCOME = Object.freeze({
  student: {
    lead: 'Write group assignments with your group, see what counts towards your grade, and hand in on time.',
    points: ['Join your class with a code', 'Write together, live', 'Hand in and see your report'],
  },
  lecturer: {
    lead: 'Set group work, follow it to the deadline, and grade each student fairly.',
    points: ['Make classes and modules', 'Set assignments with groups', 'Read, comment and grade'],
  },
});

// Each step points at a real control by its data-tour name. A step whose control is not on the
// screen (a phone, a locked section) shows its card in the middle instead. `tryIt` steps also
// move on when the person clicks the control itself.
export const SPOTLIGHT_STEPS = Object.freeze({
  student: [
    { clip: 'join', target: 'nav-courses', title: 'Join your class', body: 'Modules is where your class, modules and assignments are. Type the code your lecturer gave you there.', tryIt: 'Click Modules' },
    { clip: 'type', target: 'nav-projects', title: 'Your group’s workspace', body: 'Workspaces lists your groups. Open one to write together; everything saves as you type.', tryIt: 'Click Workspaces' },
    { clip: 'stats', target: 'nav-progress', title: 'What is recorded', body: 'Peerlytics counts your writing time, edits and pastes. It never records the keys you press. My progress shows your own numbers.' },
    { clip: 'report', target: 'nav-aiReport', title: 'Your report and grade', body: 'After you hand in, your report, grade and your lecturer’s comments are here. AI detection is a signal, not proof.' },
    { clip: 'calendar', target: 'nav-calendar', title: 'Deadlines', body: 'Calendar shows every deadline. You are also reminded before one comes up.' },
    { clip: 'bell', target: 'header-bell', title: 'Notifications', body: 'Invitations, comments and released grades arrive here.' },
    { clip: 'settings', target: 'header-avatar', title: 'Settings', body: 'Your profile, theme, language and notifications. Appearance can show this tour again.' },
  ],
  lecturer: [
    { clip: 'classes', target: 'nav-courses', title: 'Classes and modules', body: 'In Modules, make a class and its modules, then set assignments. Each assignment gets its groups and one code for students.', tryIt: 'Click Modules' },
    { clip: 'inbox', target: 'nav-storage', title: 'Submitted Work', body: 'You see a group’s work only after they hand it in. It arrives here; open it to read and comment.', tryIt: 'Click Submitted Work' },
    { clip: 'grade', target: 'nav-grading', title: 'Grading', body: 'The suggested grade comes from time, edits, writing and tasks, with penalties only for the student responsible. AI detection is a signal, not proof. Your grade is final.' },
    { clip: 'calendar', target: 'nav-calendar', title: 'Deadlines', body: 'Calendar shows the deadlines you set. Students are reminded before them.' },
    { clip: 'bell', target: 'header-bell', title: 'Notifications', body: 'Hand-ins and students who have not started arrive here.' },
    { clip: 'settings', target: 'header-avatar', title: 'Settings', body: 'Your profile, the Monday email and the theme. Appearance can show this tour again.' },
  ],
});

// PEER-69: the main tour ends on a card that says what to do next.
export const FINISH = Object.freeze({
  student: { clip: 'done', title: 'You’re all set', body: 'Next: join your class in Modules with your lecturer’s code. The first time you open a document, an editor tour can show you every tool.' },
  lecturer: { clip: 'done', title: 'You’re all set', body: 'Next: make your first class in Modules. The getting-started list on Workspaces ticks itself off as you go.' },
});

export const spotlightFor = (role) => (SPOTLIGHT_STEPS[role] ? [...SPOTLIGHT_STEPS[role], FINISH[role]] : []);

/**
 * The getting-started list. `facts` are counts and flags from the person's own data:
 * classes, courses (with nextAssignment), groups, submissions, and steps marked done
 * (`opened` a document, `graded` a student, any step once seen done).
 */
export function checklistFor(role, facts = {}) {
  const marked = new Set(facts.marked || []);
  const n = (v) => (Array.isArray(v) ? v.length : Number(v) || 0);
  const items =
    role === 'lecturer'
      ? [
          { id: 'class', label: 'Make or join a class', hint: 'Modules → Make a class', tab: 'courses', done: n(facts.classes) > 0 },
          { id: 'module', label: 'Add a module', hint: 'Open the class and add a module', tab: 'courses', done: n(facts.courses) > 0 },
          {
            id: 'assignment',
            label: 'Set an assignment',
            hint: 'In a module, Assignments → New assignment',
            tab: 'courses',
            done: Array.isArray(facts.courses) && facts.courses.some((c) => c?.nextAssignment),
          },
          { id: 'graded', label: 'Grade a hand-in', hint: 'Submitted Work → open one → Grading', tab: 'storage', done: false },
        ]
      : [
          { id: 'class', label: 'Join your class', hint: 'Modules → type your class code', tab: 'courses', done: n(facts.classes) > 0 },
          { id: 'group', label: 'Get into a group', hint: 'Use the assignment code from your lecturer', tab: 'courses', done: n(facts.groups) > 0 },
          { id: 'opened', label: 'Open your group’s document', hint: 'Workspaces → your group → a document', tab: 'projects', done: false },
          { id: 'handIn', label: 'Hand in your work', hint: 'From the document, before the deadline', tab: 'projects', done: n(facts.submissions) > 0 },
        ];
  return items.map((item) => ({ ...item, done: item.done || marked.has(item.id) }));
}

/** { done, total, percent, complete } for a checklist. */
export function checklistProgress(items) {
  const done = items.filter((i) => i.done).length;
  const total = items.length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0, complete: total > 0 && done === total };
}

// PEER-69: the editor walkthrough. Every step points at a real control in the document screen
// (data-tour names in WorkspacePanel, EditorToolbar, SectionTabBar and WorkspaceEditor) and has
// a small animation (DemoClip.jsx). `optional` steps are left out when their control is not on
// the screen (no sections, a free workspace without Submit, the tools folded away on a phone);
// the others show their card in the middle then. Steps without a target are cards on their own.
export const EDITOR_TOUR = Object.freeze([
  { chapter: 'Start', target: 'doc-title', clip: 'type', title: 'Your document', body: 'This is your group’s document. Everyone in the group can open it, and what anyone writes shows up for the others straight away.' },
  { chapter: 'Start', target: 'doc-status', clip: 'save', title: 'Saved as you type', body: 'There is no Save button. This shows “Saving…” and then “All changes saved”, or who else is writing right now.' },
  { chapter: 'Start', target: 'doc-sections', optional: true, clip: 'sections', title: 'Sections', body: 'Long work is split into sections, each with an owner. You write in your own; + Section adds one that is yours. Owning a section is not the same as writing it: the report shows who really wrote each part.' },
  { chapter: 'Start', target: 'doc-people', optional: true, clip: 'people', title: 'Who is here', body: 'The people in the document right now. Add people invites a classmate to the workspace.' },
  { chapter: 'Write', target: 'tb-style', clip: 'format', title: 'Headings', body: 'Choose Heading 1, 2 or 3 to give your work a structure. Headings make the outline and the contents page.' },
  { chapter: 'Write', target: 'tb-bold', clip: 'keys', title: 'Bold, italic and more', body: 'Select text, then click, or press Ctrl + B, I or U. Colours, highlight, alignment, spacing and indents sit next to them (under More tools on a small screen).' },
  { chapter: 'Write', target: 'tb-lists', clip: 'lists', title: 'Lists and checklists', body: 'Bulleted and numbered lists, plus checklists your group can tick off.' },
  { chapter: 'Write', target: 'doc-page', clip: 'slash', title: 'Type / for anything', body: 'At the start of an empty line, type / to open a menu of headings, lists, tables, pictures and more. Keep typing to narrow it down.' },
  { chapter: 'Insert', target: 'tb-cite', optional: true, clip: 'cite', title: 'Citations, footnotes, equations', body: 'Cite a source and the reference list builds itself, in APA 7, Harvard or IEEE. Footnotes and equations are right beside it.' },
  { chapter: 'Insert', target: 'tb-table', optional: true, clip: 'insert', title: 'Tables and pictures', body: 'Add a table or a picture. Click a picture to resize, align or caption it; figure numbers are added for you.' },
  { chapter: 'Insert', target: 'tb-link', clip: 'format', title: 'Links', body: 'Select words and press Ctrl + K to turn them into a link.' },
  { chapter: 'Tidy up', target: 'tb-find', optional: true, clip: 'find', title: 'Find, replace and outline', body: 'Ctrl + F finds and replaces words. The Outline button next to it lists your headings, so you can jump around a long document.' },
  { chapter: 'Tidy up', target: 'tb-pagesetup', optional: true, clip: 'page', title: 'Page setup', body: 'Paper, margins, header, footer, page numbers, a cover page and contents. The APA 7 button sets all of it for APA in one click.' },
  { chapter: 'Tidy up', target: 'tb-shortcuts', optional: true, clip: 'keys', title: 'Every shortcut', body: 'Ctrl + / (⌘ + / on a Mac) lists all the keyboard shortcuts.' },
  { chapter: 'Together', target: 'doc-comments', optional: true, clip: 'comment', title: 'Comments', body: 'Select text and leave a comment for your group. Your lecturer never sees these comments.' },
  { chapter: 'Together', target: 'doc-versions', optional: true, clip: 'versions', title: 'Versions', body: 'Name a version before a big change, and go back to any earlier one if you need to.' },
  { chapter: 'Finish', target: 'doc-preview', optional: true, clip: 'preview', title: 'Merge & Preview', body: 'See the whole document as one page, the way it will be handed in, and what is still missing before you submit.' },
  { chapter: 'Finish', target: 'doc-download', optional: true, clip: 'download', title: 'Download', body: 'Save the whole document as a Word file or a PDF, or print it.' },
  { chapter: 'Finish', target: 'doc-aicheck', optional: true, clip: 'ai', title: 'AI check', body: 'Check this document’s writing and AI before you hand in. AI detection is a signal, not proof.' },
  { chapter: 'Finish', target: 'doc-submit', optional: true, clip: 'submit', title: 'Hand in', body: 'When your group is ready, one person submits before the deadline. Your lecturer can read the work only after that.' },
  { chapter: 'Good to know', clip: 'paste', title: 'What is recorded', body: 'Peerlytics counts your writing time, edits and pastes. It never records the keys you press. Pasted text is noted, so write in your own words.' },
  { chapter: 'Good to know', target: 'doc-tour', clip: 'done', title: 'That’s the editor', body: 'You can take this tour again any time with the Editor tour button up here. Want to try the tools first? Open the practice page: nothing there is saved.' },
]);

/**
 * The steps to show: optional ones only when `has(target)` says their control is on the screen.
 * Steps without a target always stay.
 */
export function pickSteps(steps, has) {
  return steps.filter((s) => !s.optional || !s.target || has(s.target));
}

/** Only true and known keys are kept from users/{uid}.onboarding. */
export function cleanOnboarding(raw) {
  const steps = Array.isArray(raw?.steps) ? raw.steps.filter((s) => typeof s === 'string' && s.length <= 20).slice(0, 10) : [];
  // PEER-71: welcomeSeen (the welcome tour, also for accounts older than ONBOARDING_SINCE) and
  // markingSeen (the lecturer's marking tour invitation).
  return { checklistDone: raw?.checklistDone === true, editorTipsSeen: raw?.editorTipsSeen === true, welcomeSeen: raw?.welcomeSeen === true, markingSeen: raw?.markingSeen === true, steps };
}

/**
 * Where the step card goes next to a highlighted control: to its right, else below, else above,
 * else in the middle; always kept inside the window. `rect` is the control's box (or null),
 * `card` the card's { width, height }, `view` the window's { width, height }.
 */
export function placeCard(rect, card, view, gap = 14) {
  const margin = 12;
  const clampX = (x) => Math.max(margin, Math.min(x, view.width - card.width - margin));
  const clampY = (y) => Math.max(margin, Math.min(y, view.height - card.height - margin));
  const centre = { left: clampX((view.width - card.width) / 2), top: clampY((view.height - card.height) / 2), side: 'centre' };
  if (!rect || rect.width <= 0 || rect.height <= 0) return centre;
  if (rect.right + gap + card.width + margin <= view.width) {
    return { left: rect.right + gap, top: clampY(rect.top + rect.height / 2 - card.height / 2), side: 'right' };
  }
  if (rect.bottom + gap + card.height + margin <= view.height) {
    return { left: clampX(rect.left + rect.width / 2 - card.width / 2), top: rect.bottom + gap, side: 'below' };
  }
  if (rect.top - gap - card.height >= margin) {
    return { left: clampX(rect.left + rect.width / 2 - card.width / 2), top: rect.top - gap - card.height, side: 'above' };
  }
  return centre;
}

// PEER-70: the practice page. A separate editor in a window of its own: nothing typed there is
// saved, sent anywhere or counted (no live editing, no tracking, no paste events). Each task is
// ticked from the practice document itself (ProseMirror JSON), so it ticks the moment it is done.
export const PRACTICE_START = '<p>Practise here. Nothing on this page is saved, tracked or shared.</p><p></p>';

export const PRACTICE_TASKS = Object.freeze([
  { id: 'heading', label: 'Make a heading', hint: 'Type a title, then pick Heading 1 in the style box, or type / and choose Heading 1.' },
  { id: 'bold', label: 'Make a word bold', hint: 'Double-click a word, then press Ctrl + B (⌘ + B on a Mac).' },
  { id: 'list', label: 'Start a bulleted list', hint: 'On an empty line type /bul and press Enter.' },
  { id: 'check', label: 'Tick a checklist box', hint: 'Type /check, press Enter, write a task, then tick its box.' },
  { id: 'table', label: 'Insert a table with /', hint: 'On an empty line type /table and press Enter.' },
  { id: 'link', label: 'Add a link', hint: 'Select some words, press Ctrl + K and type a web address.' },
]);

/** The ids of the practice tasks done in this document (ProseMirror JSON, doc.toJSON()). */
export function practiceDone(json) {
  const done = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'heading') done.add('heading');
    if (node.type === 'bulletList' || node.type === 'orderedList') done.add('list');
    if (node.type === 'taskItem' && node.attrs?.checked === true) done.add('check');
    if (node.type === 'table') done.add('table');
    for (const mark of node.marks || []) {
      if (mark.type === 'bold' && String(node.text || '').trim()) done.add('bold');
      if (mark.type === 'link' && mark.attrs?.href) done.add('link');
    }
    (node.content || []).forEach(walk);
  };
  walk(json);
  return PRACTICE_TASKS.map((t) => t.id).filter((id) => done.has(id));
}

// PEER-71: the lecturer's marking tour. It walks from Submitted Work to the AI Report and Grading;
// "try it" steps move on when the real menu item is clicked. Steps whose screen needs a
// hand-in the lecturer doesn't have yet show their card in the middle.
export const MARKING_TOUR = Object.freeze([
  { chapter: 'Find the work', target: 'nav-storage', tryIt: 'Click Submitted Work', clip: 'inbox', title: 'Submitted Work', body: 'Everything students hand in to you arrives here, by project. You never see a group’s workspace before they hand in.' },
  { chapter: 'Find the work', target: 'css:[aria-label="Search submissions"]', optional: true, clip: 'find', title: 'Find a hand-in', body: 'Search by file, student or project, and filter by status. Select a hand-in to open the marking screens for it.' },
  { chapter: 'Read it', target: 'nav-aiReport', tryIt: 'Click AI Report', clip: 'report', title: 'The AI Report', body: 'The writing feedback, difficulty and AI likelihood for the selected hand-in. AI detection is a signal, not proof: read the work before you decide anything.' },
  { chapter: 'Read it', clip: 'people', title: 'Who wrote what', body: 'For each part of the text the report shows who actually wrote it, from the live editor. A section’s owner is not assumed to be its writer.' },
  { chapter: 'Read it', clip: 'paste', title: 'Pastes and versions', body: '“Why this grade?” lists each student’s paste events, and the document’s versions show how it grew. Pasted text is a reason to look closer, not proof of copying.' },
  { chapter: 'Grade it', target: 'nav-grading', tryIt: 'Click Grading', clip: 'grade', title: 'The suggested grade', body: 'Time, Edits, Writing and Tasks, weighted by the assignment’s rubric, out of 10. Deductions go only to the student responsible, never the whole group.' },
  { chapter: 'Grade it', clip: 'keys', title: 'Your grade is final', body: 'Change any grade and say why; a note per rubric part is optional. Your override is kept with who and when, and always wins over the suggestion.' },
  { chapter: 'Grade it', clip: 'settings', title: 'Anonymous marking', body: 'While you mark, students show as Student A, B, C… so names can’t sway the grade. Their names come back when you release the grades.' },
  { chapter: 'Release', target: 'grade-release', optional: true, clip: 'submit', title: 'Release grades', body: 'Students can’t see their grades until you press Release grades. Then every student in the group sees theirs at the same time.' },
  { chapter: 'Release', clip: 'done', title: 'That’s marking', body: 'Start this tour again any time from the ? menu at the top of the screen.' },
]);

const pick = (role, text) => (typeof text === 'string' ? text : text[role] || text.student);

// PEER-71: a short tour of the screen that is open, from the ? menu. Bodies may differ by role.
const SCREENS = {
  projects: [
    { target: 'css:.pl-content h1', clip: 'type', title: 'Workspaces', body: { student: 'Every group you are in. Open one to see its documents, files and group tasks.', lecturer: 'Your workspaces. Students’ group work reaches you under Submitted Work once they hand in.' } },
    { target: 'ws-new', optional: true, clip: 'sections', title: 'New workspace', body: 'Makes a workspace of your own. A group for an assignment is made for you when you join it with your lecturer’s code.' },
    { target: 'css:[aria-label="Getting started"]', optional: true, clip: 'done', title: 'Getting started', body: 'These steps tick themselves off as you go.' },
    { clip: 'lists', title: 'Inside a workspace', body: 'Documents open in the editor, which has its own Editor tour. The Tasks tab lists the group’s tasks; only the person a task is given to can tick it.' },
  ],
  courses: [
    { target: 'css:.pl-content h1', clip: 'classes', title: 'Modules', body: { student: 'Your class, its modules and their assignments.', lecturer: 'Your classes and modules. Open a module for its Overview, Assignments, Groups, Members and Grades.' } },
    { target: 'css:.pl-content form', optional: true, clip: 'join', title: 'Join with a code', body: { student: 'Type the class code from your lecturer here. An assignment code puts you in a group.', lecturer: 'Join a class with a lecturer code, or make your own class.' } },
    { target: 'css:[aria-labelledby="my-courses-heading"]', optional: true, clip: 'classes', title: 'Your modules', body: 'Search and filter them. Each module shows its next assignment and deadline.' },
    { clip: 'calendar', title: 'Assignments', body: { student: 'An assignment shows its brief, deadline and your group. Join a group with the code your lecturer gives you.', lecturer: 'Set an assignment with its groups, deadline, rubric and word goal; students join a group with one code. Anonymous marking is on unless you turn it off.' } },
  ],
  storage: [
    { target: 'css:.pl-content h1', clip: 'inbox', title: 'Submitted Work', body: { student: 'Everything your groups handed in, by project.', lecturer: 'Work handed in to you, by project. You see a group’s work only after they hand it in.' } },
    { target: 'css:[aria-label="Search submissions"]', optional: true, clip: 'find', title: 'Search', body: 'Find a hand-in by file, person or project.' },
    { target: 'css:[aria-label="Show submissions with status"]', optional: true, clip: 'lists', title: 'Status', body: 'Show only pending, submitted or reviewed work.' },
    { clip: 'report', title: 'Open one', body: { student: 'Open a hand-in to read it again or download it. Your report and grade are under My Report.', lecturer: 'Select a hand-in to unlock the AI Report and Grading for it. The ? menu also has a full marking tour.' } },
  ],
  aiReport: [
    { target: 'css:.pl-content h1', clip: 'report', title: { student: 'My Report', lecturer: 'AI Report' }, body: { student: 'After you hand in, your feedback, grade and your lecturer’s comments are here. A grade shows once your lecturer releases it.', lecturer: 'Feedback, difficulty, AI likelihood and who wrote what for the selected hand-in.' } },
    { clip: 'ai', title: 'AI detection', body: 'AI detection is a signal, not proof. It never decides a grade on its own; it is at most a small deduction the lecturer can override.' },
  ],
  grading: [
    { target: 'css:.pl-content h1', clip: 'grade', title: 'Grading', body: 'A suggested grade for each student: Time, Edits, Writing and Tasks, weighted by the rubric, then deductions for the student responsible only.' },
    { target: 'grade-release', optional: true, clip: 'submit', title: 'Release grades', body: 'Students see their grades only once you release them.' },
    { clip: 'keys', title: 'Your grade is final', body: 'Override any suggestion and say why. AI detection is a signal, not proof.' },
  ],
  calendar: [
    { target: 'css:.pl-content h1', clip: 'calendar', title: 'Calendar', body: 'Every deadline across your modules and workspaces.' },
    { target: 'css:[aria-label="Calendar view"]', optional: true, clip: 'stats', title: 'Month, week or timeline', body: 'Switch how the deadlines are laid out.' },
    { clip: 'bell', title: 'Reminders', body: { student: 'You are reminded before a deadline, and saved work is handed in automatically when it is due.', lecturer: 'Students are reminded before your deadlines; you are told who hasn’t started.' } },
  ],
  progress: [
    { target: 'css:.pl-content h1', clip: 'stats', title: 'My progress', body: 'Your own writing time, edits, pastes, tasks, hand-ins and grades in every workspace.' },
    { target: 'css:[aria-label="Totals"]', optional: true, clip: 'stats', title: 'Your totals', body: 'Added up across all your workspaces.' },
    { clip: 'paste', title: 'What is recorded', body: 'Only time, counts, paste events and versions. Peerlytics never records the keys you press.' },
  ],
};

/** The tour of a screen for a role, or [] when that screen has none. */
export function screenTour(tab, role) {
  return (SCREENS[tab] || []).map((s) => ({ ...s, title: pick(role, s.title), body: pick(role, s.body) }));
}

/** The screens that have a tour. */
export const SCREEN_TABS = Object.freeze(Object.keys(SCREENS));

/**
 * PEER-71: whether the welcome tour shows now. Once for every student and lecturer, also accounts
 * older than ONBOARDING_SINCE (which only had the card tour); never again once welcomeSeen, or for
 * a new account that already finished it (tourSeen); always when asked for again (forced).
 */
export function shouldWelcome({ enabled, forced = false, welcomeSeen = false, isNew = false, tourSeen = false }) {
  if (!enabled) return false;
  if (forced) return true;
  return !(welcomeSeen || (isNew && tourSeen));
}
