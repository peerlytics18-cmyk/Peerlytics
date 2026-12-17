import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextNameChange } from './nameChange.js';

const DAY = 86_400_000;
test('a name can change again 30 days after the last change', () => {
  const at = Date.UTC(2026, 11, 1);
  assert.equal(nextNameChange(null, at), null);
  assert.equal(nextNameChange(at, at + 29 * DAY), at + 30 * DAY);
  assert.equal(nextNameChange(at, at + 30 * DAY), null);
  assert.equal(nextNameChange({ toMillis: () => at }, at + DAY), at + 30 * DAY);
  assert.equal(nextNameChange(new Date(at), at + DAY), at + 30 * DAY);
});
