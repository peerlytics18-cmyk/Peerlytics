import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canManageSection,
  canWriteSection,
  describeSections,
  descendantIds,
  MAX_SECTION_DEPTH,
  moveProblem,
  orderSections,
  sectionNumbers,
} from './sections.js';

const S = (id, parentId = null, order = 0, extra = {}) => ({ id, parentId, order, ...extra });

test('anyone writes in a section nobody owns; once owned, its owner and editors', () => {
  assert.equal(canWriteSection('a', S('s')), true);
  assert.equal(canWriteSection('a', S('s', null, 0, { ownerId: 'a' })), true);
  assert.equal(canWriteSection('a', S('s', null, 0, { ownerId: 'b' })), false);
  assert.equal(canWriteSection('a', S('s', null, 0, { ownerId: 'b', editorIds: ['a'] })), true);
  assert.equal(canWriteSection('a', null), false);
  assert.equal(canWriteSection(null, S('s')), false);
});

test('only the owner manages an owned section; editors write but do not manage', () => {
  assert.equal(canManageSection('a', S('s')), true);
  assert.equal(canManageSection('a', S('s', null, 0, { ownerId: 'a' })), true);
  assert.equal(canManageSection('a', S('s', null, 0, { ownerId: 'b', editorIds: ['a'] })), false);
});

test('sections come in outline order with depths and numbers', () => {
  const ordered = orderSections([S('c', null, 2), S('a', null, 0), S('a2', 'a', 1), S('a1', 'a', 0), S('b', null, 1), S('x', 'gone', 0)]);
  // "x" lost its parent, so it is shown at the top level; it ties with "a" on order 0 and
  // comes after it by id, so every browser shows the same outline.
  assert.deepEqual(ordered.map((s) => [s.id, s.depth]), [['a', 0], ['a1', 1], ['a2', 1], ['x', 0], ['b', 0], ['c', 0]]);
  assert.deepEqual(sectionNumbers(ordered), ['1', '1.1', '1.2', '2', '3', '4']);
});

test('a loop in bad data does not hang the outline', () => {
  const ordered = orderSections([S('a', 'b'), S('b', 'a'), S('c')]);
  assert.deepEqual(ordered.map((s) => s.id), ['c']);
});

test('moves are refused into itself, under a missing parent or too deep', () => {
  const list = [S('a'), S('a1', 'a'), S('a11', 'a1'), S('b')];
  assert.deepEqual(descendantIds(list, 'a'), ['a1', 'a11']);
  assert.equal(moveProblem(list, 'b', null), null);
  assert.equal(moveProblem(list, 'b', 'a'), null);
  assert.equal(moveProblem(list, 'a', 'a11'), 'INSIDE_ITSELF');
  assert.equal(moveProblem(list, 'a', 'a'), 'INSIDE_ITSELF');
  assert.equal(moveProblem(list, 'b', 'nope'), 'NO_PARENT');
  assert.equal(MAX_SECTION_DEPTH, 3);
  assert.equal(moveProblem(list, 'b', 'a11'), 'TOO_DEEP');
  // A new section (no id yet) under a sub-section is fine; under a sub-sub-section it is not.
  assert.equal(moveProblem(list, null, 'a1'), null);
  assert.equal(moveProblem(list, null, 'a11'), 'TOO_DEEP');
  // b with a child can't go under a1: that would make a fourth level.
  assert.equal(moveProblem([...list, S('b1', 'b')], 'b', 'a1'), 'TOO_DEEP');
});

test('the tab bar gets numbers and what this person may do in each section', () => {
  const list = describeSections([S('m', null, 1, { ownerId: 'b', editorIds: ['a'], status: 'odd' }), S('i', null, 0), S('m1', 'm', 0, { ownerId: 'a' })], 'a');
  assert.deepEqual(
    list.map((s) => [s.id, s.number, s.status, s.canWrite, s.canManage]),
    [['i', '1', 'draft', true, true], ['m', '2', 'draft', true, false], ['m1', '2.1', 'draft', true, true]]
  );
  assert.deepEqual(describeSections([S('x', null, 0, { ownerId: 'b' })], 'a').map((s) => [s.canWrite, s.canManage]), [[false, false]]);
});
