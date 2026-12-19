import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDITOR_TIPS,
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
    const steps = spotlightFor(role);
    assert.ok(steps.length >= 5);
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
  assert.deepEqual(cleanOnboarding(null), { checklistDone: false, editorTipsSeen: false, steps: [] });
  assert.deepEqual(
    cleanOnboarding({ checklistDone: 'yes', editorTipsSeen: true, steps: ['class', 4, 'x'.repeat(30)], extra: 1 }),
    { checklistDone: false, editorTipsSeen: true, steps: ['class'] },
  );
  assert.equal(cleanOnboarding({ steps: Array.from({ length: 20 }, (_, i) => `s${i}`) }).steps.length, 10);
});

test('the editor tips name the slash menu and the shortcuts list', () => {
  assert.equal(EDITOR_TIPS.length, 3);
  assert.match(EDITOR_TIPS[0].body, /\//);
  assert.match(EDITOR_TIPS[1].body, /Ctrl \+ \//);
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
