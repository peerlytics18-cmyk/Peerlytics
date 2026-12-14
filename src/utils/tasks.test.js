import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTaskTitle, sortTasks, taskCounts, taskEvents, taskTitleError } from './tasks.js';

const at = (iso) => ({ toMillis: () => Date.parse(iso) });
const tasks = [
  { id: 'a', title: 'Intro', assigneeId: 'u1', assigneeName: 'Sonam', createdByName: 'Kezang', createdAt: at('2026-12-01T09:00:00Z'), done: true, doneAt: at('2026-12-03T10:00:00Z') },
  { id: 'b', title: 'Method', assigneeId: 'u1', assigneeName: 'Sonam', createdByName: 'Sonam', createdAt: at('2026-12-02T09:00:00Z'), done: false, doneAt: null },
  { id: 'c', title: 'Results', assigneeId: 'u2', assigneeName: 'Kezang', createdByName: 'Kezang', createdAt: at('2026-11-30T09:00:00Z'), done: false, doneAt: null },
];

test('PEER-43: counts only the tasks given to that person', () => {
  assert.deepEqual(taskCounts(tasks, 'u1'), { assigned: 2, done: 1 });
  assert.deepEqual(taskCounts(tasks, 'u2'), { assigned: 1, done: 0 });
  assert.deepEqual(taskCounts(tasks, 'nobody'), { assigned: 0, done: 0 });
  assert.deepEqual(taskCounts(undefined, 'u1'), { assigned: 0, done: 0 });
});

test('titles are trimmed, required and limited', () => {
  assert.equal(cleanTaskTitle('  Write   the intro '), 'Write the intro');
  assert.equal(taskTitleError('   '), 'Write what needs doing.');
  assert.match(taskTitleError('x'.repeat(201)), /under 200/);
  assert.equal(taskTitleError('Fine'), null);
});

test('the events are what the documents record, newest first', () => {
  const ev = taskEvents(tasks);
  assert.deepEqual(ev.map((e) => `${e.kind}:${e.title}`), ['done:Intro', 'added:Method', 'added:Intro', 'added:Results']);
  assert.equal(ev[0].who, 'Sonam');
  assert.equal(ev[2].for, 'Sonam');
});

test('open tasks come first, oldest first; then done ones', () => {
  assert.deepEqual(sortTasks(tasks).map((t) => t.id), ['c', 'b', 'a']);
});
