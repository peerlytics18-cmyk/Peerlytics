// PEER-43: the Tasks part of the suggested grade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeSubmission } from './behaviorGrade.js';

const good = { writing: { grammar: 8, clarity: 8, structure: 8, content: 8 }, timeSpentSeconds: 3600, editCount: 200 };

test('without tasks the grade is the writing score, as before', () => {
  const g = gradeSubmission({ ...good, tasksWeight: 0.25 });
  assert.equal(g.baseScore, 8);
  assert.equal(g.recommendedScore, 8);
  assert.equal(g.tasksScore, null);
  assert.equal(g.tasksWeight, 0);
});

test('tasks blend in by the assignment weight', () => {
  const all = gradeSubmission({ ...good, tasks: { assigned: 4, done: 4 }, tasksWeight: 0.25 });
  assert.equal(all.tasksScore, 10);
  assert.equal(all.baseScore, 8.5); // 0.75 × 8 + 0.25 × 10
  const half = gradeSubmission({ ...good, tasks: { assigned: 4, done: 2 }, tasksWeight: 0.25 });
  assert.equal(half.baseScore, 7.3); // 6 + 1.25 → 7.25, shown to one decimal
  const none = gradeSubmission({ ...good, tasks: { assigned: 2, done: 0 }, tasksWeight: 0.5 });
  assert.equal(none.baseScore, 4);
  assert.match(none.lecturerNote, /Tasks 0\/10 \(0 of 2 of their tasks done by the deadline\), weighted 50%/);
});

test('a weight of 0 leaves tasks out, and done never counts above assigned', () => {
  assert.equal(gradeSubmission({ ...good, tasks: { assigned: 3, done: 0 }, tasksWeight: 0 }).baseScore, 8);
  assert.equal(gradeSubmission({ ...good, tasks: { assigned: 2, done: 9 }, tasksWeight: 0.25 }).tasksScore, 10);
});

test('penalties still come off in full after the blend', () => {
  const g = gradeSubmission({ ...good, pastePercentage: 80, tasks: { assigned: 2, done: 2 }, tasksWeight: 0.25 });
  assert.equal(g.penalties.paste, 4);
  assert.equal(g.recommendedScore, 4.5); // 8.5 − 4
  assert.ok(g.flags.includes('High Paste Usage'));
});
