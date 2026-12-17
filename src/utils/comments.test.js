import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mentionsIn, threadsOf } from './comments.js';

const people = [{ id: 's', name: 'Sonam' }, { id: 'sd', name: 'Sonam Dorji' }, { id: 'k', name: 'Kezang' }];

test('mentions are whole names, and the longest name wins', () => {
  assert.deepEqual(mentionsIn('@Sonam Dorji please check', people), ['sd']);
  assert.deepEqual(mentionsIn('@sonam and @Kezang, look', people).sort(), ['k', 's']);
  assert.deepEqual(mentionsIn('@Sonam Dorji and @Sonam', people).sort(), ['s', 'sd']);
  assert.deepEqual(mentionsIn('@Sonamla, mail a@Kezangs.bt', people), []);
  assert.deepEqual(mentionsIn('', people), []);
  assert.deepEqual(mentionsIn('@Pema', [{ id: 'p1', name: 'Pema' }, { id: 'p2', name: 'Pema' }]), ['p1', 'p2']);
});

test('threads are newest first with their replies in order', () => {
  const list = [
    { id: 'r2', parentId: 'a', at: '2026-12-03' },
    { id: 'a', parentId: null, at: '2026-12-01' },
    { id: 'b', parentId: null, at: '2026-12-02' },
    { id: 'r1', parentId: 'a', at: '2026-12-02' },
    { id: 'new', parentId: null, at: null },
  ];
  assert.deepEqual(threadsOf(list).map((t) => [t.id, t.replies.map((r) => r.id)]), [['new', []], ['b', []], ['a', ['r1', 'r2']]]);
});
