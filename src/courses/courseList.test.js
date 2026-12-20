import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCourses, groupOf, placesOf, upcomingDeadlines } from './courseList.js';

const courses = [
  { id: 'a', code: 'CTE101', title: 'Programming', lecturerName: 'Karma', classId: 'x', className: '1IT', nextAssignment: { title: 'Late', deadline: '2027-03-01T00:00:00Z' } },
  { id: 'b', code: 'MAT101', title: 'Maths', lecturerName: 'Dawa', classId: 'y', className: '4EE', nextAssignment: { title: 'Soon', deadline: '2027-01-01T00:00:00Z' } },
  { id: 'c', code: 'ENG101', title: 'English', lecturerName: 'Dawa', classId: 'y', className: '4EE', nextAssignment: null },
];
const ids = (list) => list.map((c) => c.id);

test('modules are filtered by class and by every search word', () => {
  assert.deepEqual(ids(filterCourses(courses)), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterCourses(courses, { classId: 'y' })), ['b', 'c']);
  assert.deepEqual(ids(filterCourses(courses, { search: ' dawa  ENG ' })), ['c']);
  assert.deepEqual(ids(filterCourses(courses, { classId: 'x', search: 'maths' })), []);
});

test('deadlines are soonest first, without modules that have none', () => {
  assert.deepEqual(ids(upcomingDeadlines(courses)), ['b', 'a']);
  assert.deepEqual(ids(upcomingDeadlines(courses, 1)), ['b']);
});

test('a student has a group per assignment, and places are counted', () => {
  const groups = [
    { id: 'g1', assignmentId: 'as1', status: 'submitted', members: [{ uid: 's1' }, { uid: 's2' }] },
    { id: 'g2', assignmentId: 'as1', status: 'open', members: [] },
  ];
  assert.equal(groupOf({ groups }, 'as1', 's1').id, 'g1');
  assert.equal(groupOf({ groups }, 'as2', 's1'), null);
  assert.equal(groupOf({ groups }, 'as1', 's3'), null);
  assert.deepEqual(placesOf({ groupSize: 5 }, groups), { taken: 2, places: 10, submitted: 1 });
  assert.deepEqual(placesOf({ individual: true, groupSize: 1 }, groups), { taken: 2, places: null, submitted: 1 });
});

test('PEER-37: the lecturer home counts students once and lists the soonest deadlines', async () => {
  const { lecturerSummary } = await import('./courseList.js');
  const summary = lecturerSummary({
    classes: [{ id: '2', name: '10IT', studentCount: 3 }, { id: '1', name: '2IT', studentCount: 25 }, { id: '3', name: '4EE' }],
    courses,
    submissions: [{ id: 's1' }, { id: 's2', reviewedAt: '2026-12-01' }, { id: 's3', reviewedAt: null }],
    max: 1,
  });
  assert.deepEqual(summary.classes.map((c) => [c.name, c.students]), [['2IT', 25], ['4EE', 0], ['10IT', 3]]);
  assert.equal(summary.students, 28);
  assert.equal(summary.waiting, 2);
  assert.deepEqual(ids(summary.deadlines), ['b']);
  assert.deepEqual(lecturerSummary(), { classes: [], students: 0, waiting: 0, deadlines: [] });
});

test('PEER-74: a lecturer\'s AI-check words with module codes, and the pool', async () => {
  const { aiWordsSummary } = await import('./courseList.js');
  assert.equal(aiWordsSummary(null), null);
  assert.deepEqual(aiWordsSummary({ subscription: null, words: 0 }), { running: false });
  const out = aiWordsSummary(
    { subscription: { pool: { total: 10_000, used: 8_500, left: 1_500, share: 0.85 } }, words: 600, checks: 3, byCourse: [{ courseId: 'm1', words: 400 }, { courseId: null, words: 200 }] },
    [{ id: 'm1', code: 'CTE101', title: 'Writing' }]
  );
  assert.deepEqual(out, {
    running: true, words: 600, checks: 3, left: 1_500, total: 10_000, percent: 85, low: true,
    modules: [{ id: 'm1', name: 'CTE101', words: 400 }, { id: 'none', name: 'Workspaces', words: 200 }],
  });
});
