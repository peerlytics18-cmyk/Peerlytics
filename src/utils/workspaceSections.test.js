import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workspaceSections } from './workspaceSections.js';

test('PEER-43: own workspaces first, then each assignment with its groups in number order', () => {
  const groups = [
    { id: 'g12', name: 'Group 12', groupNumber: 12, assignmentId: 'a1', assignmentTitle: 'Report', courseCode: 'CTE101', className: '1IT' },
    { id: 'mine', name: 'Notes' },
    { id: 'g2', name: 'Group 2', groupNumber: 2, assignmentId: 'a1', assignmentTitle: 'Report', courseCode: 'CTE101', className: '1IT' },
    { id: 'b1', name: 'Group 1', groupNumber: 1, assignmentId: 'a0', assignmentTitle: 'Essay', courseCode: 'ACC201' },
    { id: 'alpha', name: 'Alpha' },
  ];
  const out = workspaceSections(groups);
  assert.deepEqual(out.map((s) => s.title), ['Your workspaces', 'ACC201 · Essay', 'CTE101 · Report']);
  assert.deepEqual(out[0].items.map((g) => g.id), ['alpha', 'mine']);
  assert.deepEqual(out[2].items.map((g) => g.id), ['g2', 'g12']);
  assert.equal(out[2].subtitle, '1IT');
  assert.deepEqual(workspaceSections([]), []);
});
