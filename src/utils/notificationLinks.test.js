import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLink, noticeType } from './notificationLinks.js';

test('PEER-38: a notification only leads to screens inside the app', () => {
  assert.deepEqual(cleanLink({ view: 'workspace', groupId: 'group-1', fileId: 'f1' }), { view: 'workspace', groupId: 'group-1', fileId: 'f1' });
  assert.deepEqual(cleanLink({ view: 'workspace', groupId: 'g1', fileId: '../x' }), { view: 'workspace', groupId: 'g1' });
  assert.deepEqual(cleanLink({ view: 'submitted', groupId: 'g1', extra: 1 }), { view: 'submitted', groupId: 'g1' });
  assert.deepEqual(cleanLink({ view: 'admin', screen: 'sa-queue' }), { view: 'admin', screen: 'sa-queue' });
  for (const bad of [
    null, 'https://evil.example', { view: 'url', href: 'https://evil.example' }, { view: 'workspace', groupId: 'a/b' },
    { view: 'workspace', groupId: 'javascript:alert(1)' }, { view: 'admin', screen: 'sa-users' }, { view: 'submitted' },
  ]) assert.equal(cleanLink(bad), null, JSON.stringify(bad));
});

test('PEER-38: unknown kinds are shown as plain information', () => {
  assert.equal(noticeType('handin'), 'handin');
  assert.equal(noticeType('<script>'), 'info');
  assert.equal(noticeType(undefined), 'info');
});

test('PEER-60: a link may open a module page', () => {
  assert.deepEqual(cleanLink({ view: 'course', courseId: '0e9f75ab-412f-49ba-907f-7382817d46ed' }), { view: 'course', courseId: '0e9f75ab-412f-49ba-907f-7382817d46ed' });
  assert.equal(cleanLink({ view: 'course', courseId: 'a/b' }), null);
});
