import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { settingsTabs } from './settingsTabs.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('every role gets the same sections; only students and lecturers can delete themselves', () => {
  const shared = ['profile', 'security', 'notifications', 'appearance'];
  for (const role of ['collegeAdmin', 'superAdmin']) assert.deepEqual(settingsTabs(role).map((t) => t.id), shared);
  for (const role of ['student', 'lecturer']) assert.deepEqual(settingsTabs(role).map((t) => t.id), [...shared, 'account']);
});

test('the dashboard and the admin screens open the same Settings and ask before logging out', () => {
  for (const shell of ['../components/peerlytics-app.jsx', '../admin/AdminShell.jsx']) {
    const source = read(shell);
    assert.match(source, /import\('\.\.\/settings\/SettingsPanel'\)/, shell);
    assert.match(source, /<LogoutConfirm/, shell);
    assert.match(source, /setSettingsTab\('notifications'\)/, shell);
  }
});

test('the Reports screen has the index its paid-per-plan totals need', () => {
  const { indexes } = JSON.parse(read('../../firestore.indexes.json'));
  const found = indexes.some((i) => i.collectionGroup === 'payments' && i.fields.map((f) => f.fieldPath).join() === 'status,plan.id,amount');
  assert.ok(found, 'payments (status, plan.id, amount)');
});
