import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canChangeItem, canDeleteWorkspace, canRenameWorkspace, cleanName, workspaceClosed } from './ownership.js';

const NOW = Date.UTC(2026, 11, 13);
const group = (extra = {}) => ({ ownerId: 'pema', memberIds: ['pema', 'dorji'], lecturerIds: [], ...extra });

test('only the owner renames and deletes a workspace', () => {
  assert.equal(canRenameWorkspace('pema', group(), NOW), true);
  assert.equal(canDeleteWorkspace('pema', group(), NOW), true);
  assert.equal(canRenameWorkspace('dorji', group(), NOW), false);
  assert.equal(canDeleteWorkspace('dorji', group(), NOW), false);
  assert.equal(canRenameWorkspace('stranger', group({ ownerId: null }), NOW), false, 'outsiders never');
});

test('a lecturer owns the workspaces they made', () => {
  const own = group({ ownerId: 'lec', memberIds: [], lecturerIds: ['lec'] });
  assert.equal(canRenameWorkspace('lec', own, NOW), true);
});

test('an older workspace with no owner stays open to its members', () => {
  assert.equal(canRenameWorkspace('dorji', group({ ownerId: undefined }), NOW), true);
});

test('assignment groups, locked or late workspaces and unused paid checks block changes', () => {
  assert.equal(canRenameWorkspace('pema', group({ assignmentId: 'a1' }), NOW), false);
  assert.equal(canRenameWorkspace('pema', group({ locked: true }), NOW), false);
  assert.equal(canRenameWorkspace('pema', group({ deadlineAt: new Date(NOW - 1) }), NOW), false);
  assert.equal(canRenameWorkspace('pema', group({ deadlineAt: { toMillis: () => NOW + 1000 } }), NOW), true);
  assert.equal(canDeleteWorkspace('pema', group({ openChecks: 1 }), NOW), false);
  assert.equal(workspaceClosed(group({ deadlineAt: '2026-12-12T00:00:00Z' }), NOW), true);
});

test('a file or folder is renamed and deleted by the person who made it', () => {
  assert.equal(canChangeItem('pema', { ownerId: 'pema' }), true);
  assert.equal(canChangeItem('dorji', { ownerId: 'pema' }), false);
  assert.equal(canChangeItem('dorji', { name: 'old file' }), true, 'no owner: any member');
  assert.equal(canChangeItem('pema', { ownerId: 'pema', submitted: true }), false);
  assert.equal(canChangeItem('pema', { ownerId: 'pema' }, { canWrite: false }), false, 'lecturers and locked workspaces');
});

test('names are trimmed and limited to 100 characters', () => {
  assert.equal(cleanName('  Field   report '), 'Field report');
  assert.equal(cleanName('   '), null);
  assert.equal(cleanName('x'.repeat(101)), null);
  assert.equal(cleanName('x'.repeat(100)).length, 100);
});
