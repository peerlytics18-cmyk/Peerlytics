import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pasteEventsFor } from './pasteEvents.js';

test('PEER-43: one student\'s pastes, oldest first, with size and a short start of the text', () => {
  const events = [
    { userId: 'u1', changeType: 'paste-large', contentSnippet: 'x'.repeat(300), timestamp: 2000 },
    { userId: 'u2', changeType: 'paste-small', contentSnippet: 'other', timestamp: 1000 },
    { userId: 'u1', changeType: 'paste-small', contentSnippet: '  a   quote ', timestamp: 1000 },
  ];
  const mine = pasteEventsFor(events, 'u1');
  assert.equal(mine.length, 2);
  assert.deepEqual(mine.map((e) => e.at), [1000, 2000]);
  assert.equal(mine[0].preview, 'a quote');
  assert.equal(mine[0].large, false);
  assert.equal(mine[1].size, 300);
  assert.equal(mine[1].preview.length, 121);
  assert.deepEqual(pasteEventsFor(undefined, 'u1'), []);
  assert.deepEqual(pasteEventsFor(events, null), []);
});
