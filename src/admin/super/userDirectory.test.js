import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directoryList, mergeUsers, withoutUser } from './userDirectory.js';

test('pages and search results add up without repeats; a changed account replaces the old one', () => {
  let m = mergeUsers(new Map(), [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
  m = mergeUsers(m, [{ id: 'b', name: 'B2' }, { id: 'c', name: 'C' }, null]);
  assert.deepEqual([...m.values()].map((u) => u.name), ['A', 'B2', 'C']);
  const before = m;
  m = withoutUser(m, 'a');
  assert.deepEqual([...m.keys()], ['b', 'c']);
  assert.equal(before.size, 3, 'a new Map each time');
});

test('an institution filter shows only its accounts; "none" those without one', () => {
  const m = mergeUsers(new Map(), [{ id: 'a', collegeId: 'c1' }, { id: 'b' }, { id: 'c', collegeId: 'c2' }]);
  assert.deepEqual(directoryList(m).map((u) => u.id), ['a', 'b', 'c']);
  assert.deepEqual(directoryList(m, { collegeId: 'c1' }).map((u) => u.id), ['a']);
  assert.deepEqual(directoryList(m, { collegeId: 'none' }).map((u) => u.id), ['b']);
});
