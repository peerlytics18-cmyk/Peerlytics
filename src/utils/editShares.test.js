import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editShares } from './editShares.js';

test('shares are whole percentages that add up to 100', () => {
  const { total, shares } = editShares([{ name: 'A', edits: 1 }, { name: 'B', edits: 1 }, { name: 'C', edits: 1 }]);
  assert.equal(total, 3);
  assert.deepEqual(shares.map((s) => s.percent), [34, 33, 33]);
});

test('a student with no edits gets no slice (it used to show 1%)', () => {
  const { shares } = editShares([{ name: 'A', edits: 40 }, { name: 'B', edits: 0 }]);
  assert.deepEqual(shares, [{ name: 'A', edits: 40, percent: 100 }]);
});

test('no edits at all: nothing to share', () => {
  assert.deepEqual(editShares([{ name: 'A', edits: 0 }, { name: 'B' }]), { total: 0, shares: [] });
  assert.deepEqual(editShares(), { total: 0, shares: [] });
});
