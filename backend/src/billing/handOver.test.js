import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handOverWrites, needsSuccessor } from './handOver.js';

const snap = (data, path = 'x/1') => ({ get: (k) => data[k], ref: { path, collection: (c) => ({ doc: (id) => ({ path: `${path}/${c}/${id}` }) }) } });

test('a hand-over is needed only for what they own or teach alone', () => {
  const shared = snap({ ownerId: 'a', lecturerIds: ['a', 'b'] });
  assert.equal(needsSuccessor('b', { classes: [shared], courses: [] }), false);
  assert.equal(needsSuccessor('a', { classes: [shared], courses: [] }), true);
  assert.equal(needsSuccessor('c', { classes: [], courses: [snap({ ownerId: 'x', lecturerIds: ['c'] })] }), true);
  assert.equal(needsSuccessor('c', { classes: [], courses: [] }), false);
});

test('without a successor the lecturer is only taken off; with one, ownership moves', () => {
  const calls = [];
  const batch = { update: (ref, data) => calls.push(['update', ref.path, data]), delete: (ref) => calls.push(['delete', ref.path]), set: (ref, data) => calls.push(['set', ref.path, data]) };
  const course = snap({ ownerId: 'a', lecturerIds: ['a', 'b'], lecturerName: 'A' }, 'courses/m');
  const group = snap({ lecturerIds: ['a'], submittedToLecturers: ['a', 'b'] }, 'groups/g');
  handOverWrites('a', null, { classes: [], courses: [course], groups: [group] }).forEach((w) => w(batch));
  assert.deepEqual(calls.map(([, p, d]) => [p, d.lecturerIds, d.ownerId, d.submittedToLecturers]), [
    ['courses/m', ['b'], undefined, undefined],
    ['groups/g', [], undefined, ['b']],
  ]);
  calls.length = 0;
  handOverWrites('a', { uid: 'b', name: 'B' }, { classes: [], courses: [course], groups: [group] }).forEach((w) => w(batch));
  assert.deepEqual(calls.map(([, p, d]) => [p, d.lecturerIds, d.ownerId, d.lecturerName, d.submittedToLecturers]), [
    ['courses/m', ['b'], 'b', 'B', undefined],
    ['groups/g', ['b'], undefined, undefined, ['b']],
  ]);
});
