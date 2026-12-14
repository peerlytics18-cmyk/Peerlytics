import { test } from 'node:test';
import assert from 'node:assert/strict';
import { locationFromSearch, searchFor } from './dashboardLocation.js';

test('the open workspace and document come back from the address', () => {
  assert.deepEqual(locationFromSearch('?ws=g1&file=file-17'), { workspaceId: 'g1', fileId: 'file-17' });
  assert.deepEqual(locationFromSearch('?ws=g1'), { workspaceId: 'g1', fileId: null });
  assert.deepEqual(locationFromSearch(''), { workspaceId: null, fileId: null });
});

test('malformed ids are ignored, and a file needs its workspace', () => {
  assert.deepEqual(locationFromSearch('?ws=../etc&file=f1'), { workspaceId: null, fileId: null });
  assert.deepEqual(locationFromSearch('?file=f1'), { workspaceId: null, fileId: null });
  assert.deepEqual(locationFromSearch('?ws=g1&file=a%20b'), { workspaceId: 'g1', fileId: null });
});

test('the address is written back, keeping other parameters', () => {
  assert.equal(searchFor({ workspaceId: 'g1', fileId: 'f1' }), '?ws=g1&file=f1');
  assert.equal(searchFor({ workspaceId: 'g1' }, '?ws=old&file=old&tab=x'), '?tab=x&ws=g1');
  assert.equal(searchFor({}, '?ws=g1&file=f1'), '');
  assert.equal(searchFor({ fileId: 'f1' }), '', 'no file without a workspace');
});
