import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byModule, formatMinutes, progressRow, progressTotals } from './progress.js';

const g = (id, more = {}) => ({ id, name: `Group ${id}`, ...more });

test('PEER-57: a row has only counts, made safe', () => {
  const row = progressRow(g('a', { courseCode: 'ENG101', assignmentTitle: 'Essay', submittedToLecturers: ['lec'], deadline: '2026-12-20T17:00' }), {
    metrics: { edits: 41.6, timeSpent: 95.4 },
    tasks: { assigned: 3, done: 5 },
    pastes: 2,
    grade: 7.5,
  });
  assert.deepEqual(row, { id: 'a', module: 'ENG101', title: 'Essay', workspace: 'Group a', minutes: 95, edits: 42, pastes: 2, tasksAssigned: 3, tasksDone: 3, handedIn: true, grade: 7.5, gradeHidden: false, deadline: '2026-12-20T17:00' });
  const empty = progressRow(g('b'), { metrics: { edits: -4, timeSpent: 'x' }, grade: NaN });
  assert.deepEqual([empty.title, empty.module, empty.minutes, empty.edits, empty.pastes, empty.tasksAssigned, empty.handedIn, empty.grade], ['Group b', '', 0, 0, 0, 0, false, null]);
});

test('PEER-57: rows are grouped by module and totals add up', () => {
  const rows = [
    progressRow(g('a', { courseCode: 'MTH', assignmentTitle: 'Proofs', deadline: '2026-10-01T10:00' }), { metrics: { edits: 10, timeSpent: 30 }, tasks: { assigned: 2, done: 1 } }),
    progressRow(g('b'), { metrics: { edits: 5, timeSpent: 10 }, pastes: 1 }),
    progressRow(g('c', { courseCode: 'ENG', assignmentTitle: 'Essay' }), { metrics: { edits: 1, timeSpent: 100 } }),
    progressRow(g('d', { courseCode: 'MTH', assignmentTitle: 'Sets', deadline: '2026-12-01T10:00', submittedToLecturers: ['x'] }), {}),
  ];
  assert.deepEqual(byModule(rows).map((m) => [m.module, m.rows.map((r) => r.id)]), [['ENG', ['c']], ['MTH', ['d', 'a']], ['', ['b']]]);
  assert.deepEqual(progressTotals(rows), { workspaces: 4, modules: 2, minutes: 140, edits: 16, pastes: 1, tasksAssigned: 2, tasksDone: 1, handedIn: 1 });
  assert.deepEqual(progressTotals([]), { workspaces: 0, modules: 0, minutes: 0, edits: 0, pastes: 0, tasksAssigned: 0, tasksDone: 0, handedIn: 0 });
});

test('PEER-57: minutes read as hours and minutes', () => {
  assert.equal(formatMinutes(0), '0 min');
  assert.equal(formatMinutes(45), '45 min');
  assert.equal(formatMinutes(60), '1 h');
  assert.equal(formatMinutes(125), '2 h 5 min');
  assert.equal(formatMinutes(null), '0 min');
});
