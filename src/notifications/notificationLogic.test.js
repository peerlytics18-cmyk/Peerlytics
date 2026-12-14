import test from 'node:test';
import assert from 'node:assert/strict';
import { badgeText, noticeView, shownIn, timeAgo, toMillis, unreadCount } from './notificationLogic.js';

const NOW = Date.parse('2026-12-14T12:00:00Z');

test('PEER-38: times read like "2 h ago"', () => {
  assert.equal(timeAgo(NOW - 20_000, NOW), 'Just now');
  assert.equal(timeAgo(NOW - 5 * 60_000, NOW), '5 min ago');
  assert.equal(timeAgo(NOW - 2 * 3_600_000, NOW), '2 h ago');
  assert.equal(timeAgo(NOW - 30 * 3_600_000, NOW), 'Yesterday');
  assert.equal(timeAgo(NOW - 3 * 86_400_000, NOW), '3 days ago');
  assert.equal(timeAgo(Date.parse('2026-10-02T12:00:00Z'), NOW), '2 Oct 2026');
  assert.equal(timeAgo(null, NOW), 'Just now');
  assert.equal(timeAgo(NOW + 5000, NOW), 'Just now', 'a clock a little ahead');
});

test('PEER-38: Firestore timestamps, dates and strings all become milliseconds', () => {
  assert.equal(toMillis({ toMillis: () => 5 }), 5);
  assert.equal(toMillis({ seconds: 2, nanoseconds: 0 }), 2000);
  assert.equal(toMillis(new Date(7)), 7);
  assert.equal(toMillis('2026-12-14T12:00:00Z'), NOW);
  assert.equal(toMillis('soon'), null);
});

test('PEER-38: a row has its kind, who did it and a safe link', () => {
  const row = noticeView({ id: 'n1', type: 'moved', actorName: 'Karma', message: 'put you in Group 2', link: { view: 'workspace', groupId: 'g2' }, read: false, createdAt: { toMillis: () => NOW - 3_600_000 } }, NOW);
  assert.deepEqual(row, { id: 'n1', type: 'moved', actorName: 'Karma', message: 'put you in Group 2', at: NOW - 3_600_000, when: '1 h ago', read: false, link: { view: 'workspace', groupId: 'g2' } });
  const evil = noticeView({ id: 'x', type: 'script', message: 'Click', link: { view: 'url', href: 'https://evil.example' } }, NOW);
  assert.deepEqual([evil.type, evil.link, evil.actorName], ['info', null, null]);
});

test('PEER-38: notifications from before keep working', () => {
  const invite = noticeView({ id: 'i', type: 'invite', groupId: 'g1', message: 'Pema put you in "Group 1"' }, NOW);
  assert.deepEqual([invite.type, invite.link], ['moved', { view: 'workspace', groupId: 'g1' }]);
  assert.equal(noticeView({ id: 'b', type: 'billing', message: 'Payment approved.' }, NOW).type, 'payment');
});

test('PEER-38: unread and all', () => {
  const list = [{ id: 'a', read: false }, { id: 'b', read: true }, { id: 'c', read: false }];
  assert.equal(unreadCount(list), 2);
  assert.deepEqual(shownIn(list, 'unread').map((n) => n.id), ['a', 'c']);
  assert.equal(shownIn(list, 'all').length, 3);
  assert.deepEqual([badgeText(3), badgeText(9), badgeText(12)], ['3', '9', '9+']);
});
