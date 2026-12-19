// PEER-64: the first-time demo for students and lecturers (tour_enabled). Pure helpers only, so
// they run under `node --test`: who gets it, the spotlight steps, the getting-started checklist
// built from the person's real data, the editor tips and where the step card goes.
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
    { target: 'nav-courses', title: 'Join your class', body: 'Modules is where your class, modules and assignments are. Type the code your lecturer gave you there.', tryIt: 'Click Modules' },
    { target: 'nav-projects', title: 'Your group’s workspace', body: 'Workspaces lists your groups. Open one to write together; everything saves as you type.', tryIt: 'Click Workspaces' },
    { target: 'nav-progress', title: 'What is recorded', body: 'Peerlytics counts your writing time, edits and pastes. It never records the keys you press. My progress shows your own numbers.' },
    { target: 'nav-aiReport', title: 'Your report and grade', body: 'After you hand in, your report, grade and your lecturer’s comments are here. AI detection is a signal, not proof.' },
    { target: 'nav-calendar', title: 'Deadlines', body: 'Calendar shows every deadline. You are also reminded before one comes up.' },
    { target: 'header-bell', title: 'Notifications', body: 'Invitations, comments and released grades arrive here.' },
    { target: 'header-avatar', title: 'Settings', body: 'Your profile, theme, language and notifications. Appearance can show this tour again.' },
  ],
  lecturer: [
    { target: 'nav-courses', title: 'Classes and modules', body: 'In Modules, make a class and its modules, then set assignments. Each assignment gets its groups and one code for students.', tryIt: 'Click Modules' },
    { target: 'nav-storage', title: 'Submitted Work', body: 'You see a group’s work only after they hand it in. It arrives here; open it to read and comment.', tryIt: 'Click Submitted Work' },
    { target: 'nav-grading', title: 'Grading', body: 'The suggested grade comes from time, edits, writing and tasks, with penalties only for the student responsible. AI detection is a signal, not proof. Your grade is final.' },
    { target: 'nav-calendar', title: 'Deadlines', body: 'Calendar shows the deadlines you set. Students are reminded before them.' },
    { target: 'header-bell', title: 'Notifications', body: 'Hand-ins and students who have not started arrive here.' },
    { target: 'header-avatar', title: 'Settings', body: 'Your profile, the Monday email and the theme. Appearance can show this tour again.' },
  ],
});

export const spotlightFor = (role) => SPOTLIGHT_STEPS[role] || [];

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

/** Tips shown once, the first time someone opens a document. */
export const EDITOR_TIPS = Object.freeze([
  { title: 'Type / for more', body: 'At the start of a line, / opens a menu of headings, lists, tables and more.' },
  { title: 'Every shortcut', body: 'Ctrl + / (⌘ + / on a Mac) lists the editor’s keyboard shortcuts.' },
  { title: 'Saved as you type', body: 'Your group sees changes live. Pasted text is noted, so write in your own words.' },
]);

/** Only true and known keys are kept from users/{uid}.onboarding. */
export function cleanOnboarding(raw) {
  const steps = Array.isArray(raw?.steps) ? raw.steps.filter((s) => typeof s === 'string' && s.length <= 20).slice(0, 10) : [];
  return { checklistDone: raw?.checklistDone === true, editorTipsSeen: raw?.editorTipsSeen === true, steps };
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
