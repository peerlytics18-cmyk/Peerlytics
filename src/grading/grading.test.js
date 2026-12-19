import test from 'node:test';
import assert from 'node:assert/strict';
import { anonymousLabel, cleanPartNotes, gradesReleasedFor, gradingName, partNoteList, PART_NOTE_MAX } from './grading.js';

test('part notes keep only known parts, trimmed and cut', () => {
  const long = 'x'.repeat(PART_NOTE_MAX + 20);
  assert.deepEqual(cleanPartNotes({ writing: '  Clear  ', time: '', edits: long, other: 'no' }), { writing: 'Clear', edits: 'x'.repeat(PART_NOTE_MAX) });
  assert.deepEqual(cleanPartNotes(null), {});
  assert.deepEqual(cleanPartNotes({ tasks: 4 }), {});
});

test('part notes are listed in rubric order', () => {
  assert.deepEqual(partNoteList({ edits: 'Few', writing: 'Good' }).map((n) => n.label), ['Writing', 'Edits']);
});

test('grades are hidden only while gradesReleased is false', () => {
  assert.equal(gradesReleasedFor({ gradesReleased: false }), false);
  assert.equal(gradesReleasedFor({ gradesReleased: true }), true);
  assert.equal(gradesReleasedFor({}), true);
  assert.equal(gradesReleasedFor(null), true);
});

test('anonymous labels run A to Z, then AA', () => {
  assert.deepEqual([0, 1, 25, 26, 27].map(anonymousLabel), ['Student A', 'Student B', 'Student Z', 'Student AA', 'Student AB']);
});

test('a name returns once the grade is saved', () => {
  const m = { name: 'Pema' };
  assert.equal(gradingName(m, 2, { hideNames: true, graded: false }), 'Student C');
  assert.equal(gradingName(m, 2, { hideNames: true, graded: true }), 'Pema');
  assert.equal(gradingName(m, 2, { hideNames: false, graded: false }), 'Pema');
});
