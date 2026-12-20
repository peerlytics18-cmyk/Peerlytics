import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EDITOR_TOUR,
  MARKING_TOUR,
  SCREEN_TABS,
  screenTour,
  shouldWelcome,
  PRACTICE_START,
  PRACTICE_TASKS,
  practiceDone,
  FINISH,
  pickSteps,
  ONBOARDING_SINCE,
  SPOTLIGHT_STEPS,
  WELCOME,
  checklistFor,
  checklistProgress,
  cleanOnboarding,
  hasOnboarding,
  isNewAccount,
  placeCard,
  spotlightFor,
} from './onboarding.js';

test('only accounts made on or after the release day are new', () => {
  assert.equal(isNewAccount(ONBOARDING_SINCE), true);
  assert.equal(isNewAccount(ONBOARDING_SINCE + 1000), true);
  assert.equal(isNewAccount(ONBOARDING_SINCE - 1), false);
  assert.equal(isNewAccount(null), false);
  assert.equal(isNewAccount(NaN), false);
});

test('the demo is for students and lecturers with the flag on; admins keep the card tour', () => {
  assert.equal(hasOnboarding({ enabled: true, role: 'student' }), true);
  assert.equal(hasOnboarding({ enabled: true, role: 'lecturer' }), true);
  assert.equal(hasOnboarding({ enabled: false, role: 'student' }), false);
  assert.equal(hasOnboarding({ enabled: true, role: 'collegeAdmin' }), false);
  assert.equal(hasOnboarding({ enabled: true, role: 'superAdmin' }), false);
  assert.deepEqual(spotlightFor('superAdmin'), []);
  assert.equal(WELCOME.collegeAdmin, undefined);
});

test('every spotlight step points at a named control and says AI is a signal, not proof', () => {
  for (const role of ['student', 'lecturer']) {
    const steps = SPOTLIGHT_STEPS[role];
    assert.ok(steps.length >= 5);
    // PEER-69: the tour ends on a "what next" card with no control of its own.
    assert.deepEqual(spotlightFor(role), [...steps, FINISH[role]]);
    for (const s of steps) {
      assert.match(s.target, /^(nav|header)-[a-zA-Z]+$/);
      assert.ok(s.title && s.body);
    }
    assert.ok(steps.some((s) => /signal, not proof/.test(s.body)), role);
    assert.ok(steps.some((s) => s.tryIt), role);
  }
  // The student is told what is and isn't recorded.
  assert.ok(SPOTLIGHT_STEPS.student.some((s) => /never records the keys/.test(s.body)));
});

test('a student\'s list is ticked from their own data', () => {
  const empty = checklistFor('student', {});
  assert.deepEqual(empty.map((i) => i.id), ['class', 'group', 'opened', 'handIn']);
  assert.ok(empty.every((i) => !i.done));
  const some = checklistFor('student', { classes: [{ id: 'c' }], groups: [{ id: 'g' }], submissions: [], marked: ['opened'] });
  assert.deepEqual(some.map((i) => i.done), [true, true, true, false]);
  assert.deepEqual(checklistProgress(some), { done: 3, total: 4, percent: 75, complete: false });
});

test('a lecturer\'s list: class, module, an upcoming assignment, then a saved grade', () => {
  const items = checklistFor('lecturer', {
    classes: [{ id: 'c' }],
    courses: [{ id: 'm', nextAssignment: { title: 'Report' } }],
    marked: ['graded'],
  });
  assert.deepEqual(items.map((i) => [i.id, i.done]), [['class', true], ['module', true], ['assignment', true], ['graded', true]]);
  assert.equal(checklistProgress(items).complete, true);
  assert.equal(checklistFor('lecturer', { courses: [{ id: 'm', nextAssignment: null }] })[2].done, false);
  // Once seen done, a step stays ticked (an assignment whose deadline has passed).
  assert.equal(checklistFor('lecturer', { courses: [], marked: ['assignment'] })[2].done, true);
});

test('every unfinished line says where to go', () => {
  for (const role of ['student', 'lecturer']) {
    for (const i of checklistFor(role)) assert.ok(['courses', 'projects', 'storage'].includes(i.tab) && i.hint);
  }
  assert.deepEqual(checklistProgress([]), { done: 0, total: 0, percent: 0, complete: false });
});

test('only true and known values are kept from the saved progress', () => {
  assert.deepEqual(cleanOnboarding(null), { checklistDone: false, editorTipsSeen: false, welcomeSeen: false, markingSeen: false, steps: [] });
  assert.deepEqual(
    cleanOnboarding({ checklistDone: 'yes', editorTipsSeen: true, welcomeSeen: true, markingSeen: 1, steps: ['class', 4, 'x'.repeat(30)], extra: 1 }),
    { checklistDone: false, editorTipsSeen: true, welcomeSeen: true, markingSeen: false, steps: ['class'] },
  );
  assert.equal(cleanOnboarding({ steps: Array.from({ length: 20 }, (_, i) => `s${i}`) }).steps.length, 10);
});

// PEER-69: the editor walkthrough.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const clipNames = [...read('./DemoClip.jsx').matchAll(/^ {2}(\w+): \(\) =>/gm)].map((m) => m[1]);
const screens = ['../components/WorkspacePanel.jsx', '../components/WorkspaceEditor.jsx', '../editor/EditorToolbar.jsx', '../editor/SectionTabBar.jsx', '../editor/DownloadMenu.jsx']
  .map(read).join('\n');

test('every editor tour step points at a control that is marked in the document screen', () => {
  assert.ok(EDITOR_TOUR.length >= 15);
  for (const s of EDITOR_TOUR) {
    assert.ok(s.title && s.body && s.chapter, s.title);
    if (!s.target) continue;
    const marked = screens.includes(`data-tour="${s.target}"`) || screens.includes(`tour="${s.target}"`)
      || (s.target.startsWith('doc-') && /data-tour=\{`doc-\$\{what\}`\}/.test(screens) && ['doc-comments', 'doc-versions'].includes(s.target));
    assert.ok(marked, `${s.target} is not marked with data-tour`);
  }
});

test('the editor tour covers every tool, says AI is a signal and what is recorded', () => {
  const text = EDITOR_TOUR.map((s) => `${s.title} ${s.body}`).join(' ');
  for (const word of ['/', 'Ctrl + /', 'Sections', 'Cite', 'Comments', 'version', 'Word file', 'PDF', 'submit']) {
    assert.ok(text.includes(word), word);
  }
  assert.match(text, /signal, not proof/);
  assert.match(text, /never records the keys/);
  // A section's owner is never said to be its writer.
  assert.match(text, /Owning a section is not the same as writing it/);
  assert.match(text, /lecturer never sees these comments/);
});

test('every step\'s animation exists', () => {
  const all = [...EDITOR_TOUR, ...SPOTLIGHT_STEPS.student, ...SPOTLIGHT_STEPS.lecturer, FINISH.student, FINISH.lecturer];
  for (const s of all) assert.ok(clipNames.includes(s.clip), `${s.title}: ${s.clip}`);
});

test('optional steps are left out when their control is missing; the rest stay', () => {
  const steps = [{ target: 'a' }, { target: 'b', optional: true }, { target: 'c', optional: true }, { title: 'no target', optional: true }];
  assert.deepEqual(pickSteps(steps, (t) => t === 'c').map((s) => s.target || s.title), ['a', 'c', 'no target']);
  // The student's always-there controls are never optional.
  for (const t of ['doc-title', 'doc-status', 'tb-style', 'tb-bold', 'doc-page']) {
    assert.equal(EDITOR_TOUR.find((s) => s.target === t).optional, undefined, t);
  }
});

test('the step card goes beside the control, else below or above, and stays on screen', () => {
  const view = { width: 1200, height: 800 };
  const card = { width: 320, height: 200 };
  const sidebar = { left: 10, top: 100, right: 210, bottom: 140, width: 200, height: 40 };
  const right = placeCard(sidebar, card, view);
  assert.equal(right.side, 'right');
  assert.equal(right.left, 224);
  assert.equal(right.top, 20);

  const header = { left: 1100, top: 10, right: 1140, bottom: 50, width: 40, height: 40 };
  const below = placeCard(header, card, view);
  assert.equal(below.side, 'below');
  assert.equal(below.top, 64);
  assert.equal(below.left, 1200 - 320 - 12); // pulled back inside the window

  const footer = { left: 1000, top: 700, right: 1190, bottom: 790, width: 190, height: 90 };
  assert.equal(placeCard(footer, card, view).side, 'above');

  const none = placeCard(null, card, view);
  assert.deepEqual(none, { left: 440, top: 300, side: 'centre' });
  assert.equal(placeCard({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }, card, view).side, 'centre');
  const tiny = placeCard(null, { width: 320, height: 200 }, { width: 300, height: 180 });
  assert.equal(tiny.left, 12);
  assert.equal(tiny.top, 12);
});

// PEER-70: the practice page.
test('practice tasks tick from the practice document itself', () => {
  const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
  const p = (...content) => ({ type: 'paragraph', content });
  assert.deepEqual(practiceDone({ type: 'doc', content: [p(text('nothing yet'))] }), []);
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [text('Title')] },
      p(text('a '), text('bold', [{ type: 'bold' }]), text(' and '), text('link', [{ type: 'link', attrs: { href: 'https://example.org' } }])),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('point'))] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(text('task'))] }] },
      { type: 'table', content: [] },
    ],
  };
  assert.deepEqual(practiceDone(doc), PRACTICE_TASKS.map((t) => t.id));
  // An unticked box, bold spaces or an empty link don't count.
  const almost = { type: 'doc', content: [
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p(text('task'))] }] },
    p(text('  ', [{ type: 'bold' }]), text('x', [{ type: 'link', attrs: { href: '' } }])),
  ] };
  assert.deepEqual(practiceDone(almost), []);
});

test('the practice page says nothing is saved and every task says how', () => {
  assert.match(PRACTICE_START, /Nothing on this page is saved, tracked or shared/);
  for (const t of PRACTICE_TASKS) assert.ok(t.label && t.hint, t.id);
  const page = read('./PracticeEditor.jsx');
  // No saving, live editing or tracking on the practice page.
  assert.doesNotMatch(page, /firestoreService|services\/api|collab|onPasteLarge|onTypingStart|localStorage/);
});

// PEER-71: the welcome tour once for everyone, screen tours and the marking tour.
test('the welcome tour comes once, also to older accounts', () => {
  assert.equal(shouldWelcome({ enabled: false }), false);
  // An older account that only had the card tour sees it once...
  assert.equal(shouldWelcome({ enabled: true, isNew: false, tourSeen: true }), true);
  // ...and never again after that.
  assert.equal(shouldWelcome({ enabled: true, isNew: false, tourSeen: true, welcomeSeen: true }), false);
  assert.equal(shouldWelcome({ enabled: true, isNew: true, tourSeen: false }), true);
  // A new account that finished it before welcomeSeen existed.
  assert.equal(shouldWelcome({ enabled: true, isNew: true, tourSeen: true }), false);
  assert.equal(shouldWelcome({ enabled: true, welcomeSeen: true, forced: true }), true);
});

test('every screen tour has words for both roles and real targets', () => {
  const marked = [...SCREEN_TABS.flatMap((tab) => ['student', 'lecturer'].flatMap((r) => screenTour(tab, r)))];
  for (const s of marked) {
    assert.equal(typeof s.title, 'string');
    assert.equal(typeof s.body, 'string');
    assert.ok(clipNames.includes(s.clip), s.title);
  }
  assert.notEqual(screenTour('storage', 'student')[0].body, screenTour('storage', 'lecturer')[0].body);
  assert.deepEqual(screenTour('nowhere', 'student'), []);
  const sources = [
    read('../components/WorkspacesScreen.jsx'), read('../grading/ReleaseGradesBar.jsx'),
    read('../components/CalendarPanel.jsx'), read('../components/StoragePanel.jsx'),
  ].join('\n');
  for (const name of ['ws-new', 'grade-release']) assert.ok(sources.includes(`data-tour="${name}"`), name);
  for (const label of ['Calendar view', 'Search submissions', 'Show submissions with status']) assert.ok(sources.includes(`aria-label="${label}"`), label);
  assert.match(read('./HelpMenu.jsx'), /data-tour="header-help"/);
});

test('the marking tour is fair about AI, authorship and penalties', () => {
  const text = MARKING_TOUR.map((s) => `${s.title} ${s.body}`).join(' ');
  assert.match(text, /signal, not proof/);
  assert.match(text, /not assumed to be its writer/);
  assert.match(text, /only to the student responsible/);
  assert.match(text, /not proof of copying/);
  assert.match(text, /Release grades/);
  for (const s of MARKING_TOUR) assert.ok(clipNames.includes(s.clip), s.title);
});
