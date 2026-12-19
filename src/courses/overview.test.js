import test from 'node:test';
import assert from 'node:assert/strict';
import { minutesText, overviewSummary } from './overview.js';

const s = (uid, name, extra = {}) => ({ uid, name, started: false, edits: 0, minutes: 0, tasksAssigned: 0, tasksDone: 0, graded: false, ...extra });

test('the summary counts groups, hand-ins, releases and grades', () => {
  const sum = overviewSummary({
    groups: [
      { id: 'g1', name: 'Group 1', handedIn: true, handedInToYou: true, released: false, students: [s('a', 'Pema', { started: true, graded: true }), s('b', 'Dorji', { started: true })] },
      { id: 'g2', name: 'Group 2', handedIn: true, handedInToYou: true, released: true, students: [s('c', 'Karma', { started: true, graded: true })] },
      { id: 'g3', name: 'Group 3', handedIn: false, released: false, students: [s('d', 'Sonam'), s('e', 'Choki', { started: true })] },
    ],
  });
  assert.deepEqual({ ...sum, notStarted: undefined }, { groups: 3, students: 5, handedIn: 2, released: 1, waitingRelease: 1, graded: 2, notStarted: undefined });
  assert.deepEqual(sum.notStarted, [{ uid: 'd', name: 'Sonam', group: 'Group 3' }]);
});

test('a student in a handed-in group is not listed as not started', () => {
  const sum = overviewSummary({ groups: [{ id: 'g', name: 'Mine', individual: true, handedIn: true, students: [s('a', 'Pema')] }] });
  assert.deepEqual(sum.notStarted, []);
  assert.equal(overviewSummary(null).groups, 0);
});

test('minutes read as hours and minutes', () => {
  assert.deepEqual([0, 40, 65, 120, -3].map(minutesText), ['0 min', '40 min', '1 h 05 min', '2 h 00 min', '0 min']);
});
