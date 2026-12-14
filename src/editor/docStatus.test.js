import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docStatus, editorsIn, formatNames, initials, timeAgo, wordCount } from './docStatus.js';

test('saved when nothing is happening', () => {
  assert.deepEqual(docStatus({}), { tone: 'saved', label: 'All changes saved', detail: '', canRetry: false });
  assert.equal(docStatus({ collab: { status: 'connected', online: true, unsynced: 0 } }).label, 'All changes synced');
});

test('classic autosave: pending, saving, then an error with a retry', () => {
  assert.equal(docStatus({ saveState: 'pending' }).label, 'Unsaved changes');
  assert.equal(docStatus({ saveState: 'saving' }).tone, 'pending');
  const err = docStatus({ saveState: 'error' });
  assert.equal(err.tone, 'error');
  assert.equal(err.canRetry, true);
  assert.match(err.detail, /still on this page/);
});

test('live editing: connecting, syncing, offline', () => {
  assert.equal(docStatus({ collab: { status: 'connecting' } }).label, 'Connecting…');
  assert.equal(docStatus({ collab: { status: 'connected', online: true, unsynced: 2 } }).label, 'Syncing…');
  const off = docStatus({ collab: { status: 'offline', online: false } });
  assert.equal(off.tone, 'pending');
  assert.equal(off.canRetry, true);
  assert.match(off.detail, /kept on this device/);
});

test('the most important state wins: an error over pending over someone editing', () => {
  assert.equal(docStatus({ saveState: 'error', others: ['Kezang'] }).tone, 'error');
  assert.equal(docStatus({ saveState: 'pending', others: ['Kezang'] }).tone, 'pending');
  const editing = docStatus({ others: ['Kezang', 'Sonam'] });
  assert.equal(editing.tone, 'editing');
  assert.equal(editing.label, 'Kezang and Sonam are editing');
});

test('a refusal is an error even on a read-only view; read-only is neutral otherwise', () => {
  const refused = docStatus({ collab: { status: 'refused', reason: 'NOT_A_MEMBER' }, readOnly: true });
  assert.equal(refused.tone, 'error');
  assert.match(refused.detail, /not a member/);
  assert.equal(refused.canRetry, false);
  assert.deepEqual(docStatus({ readOnly: true, others: ['Kezang'] }).label, 'View only');
});

test('the browser going offline shows even before the editor notices', () => {
  assert.equal(docStatus({ browserOnline: false }).label, 'Offline');
  assert.equal(docStatus({ collab: { status: 'connected', online: true, unsynced: 0 }, browserOnline: false }).label, 'Offline');
});

test('who else is in a section, without this browser', () => {
  const states = new Map([
    [1, { user: { name: 'Me', color: '#111' } }],
    [2, { user: { name: 'Kezang', color: '#222' } }],
    [3, { user: { name: 'Sonam', color: '#333' } }],
    [4, { user: null }], // left this section: connected, but not in it
    [5, {}],
  ]);
  assert.deepEqual(editorsIn(states, 1), [
    { name: 'Kezang', color: '#222' },
    { name: 'Sonam', color: '#333' },
  ]);
});

test('small text helpers', () => {
  assert.equal(formatNames(['A']), 'A');
  assert.equal(formatNames(['A', 'B', 'C', 'D']), 'A, B and 2 others');
  assert.equal(formatNames(['A', 'A']), 'A');
  assert.equal(initials('Sonam Dorji'), 'SD');
  assert.equal(initials('kezang'), 'KE');
  assert.equal(initials(''), '?');
  assert.equal(wordCount('  one two\nthree '), 3);
  assert.equal(wordCount(''), 0);
  const now = 10_000_000;
  assert.equal(timeAgo(now - 10_000, now), 'just now');
  assert.equal(timeAgo(now - 20 * 60_000, now), '20 min ago');
  assert.equal(timeAgo(now - 3 * 3_600_000, now), '3 h ago');
  assert.equal(timeAgo(null, now), '');
});
