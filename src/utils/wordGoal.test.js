import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanWordGoal, goalProgress, readWordGoal } from './wordGoal.js';

test('only a real range counts as a goal', () => {
  assert.deepEqual(cleanWordGoal({ min: 1000, max: 1500, x: 1 }), { min: 1000, max: 1500 });
  for (const bad of [null, {}, { min: 5 }, { min: 10, max: 10 }, { min: 0, max: 5 }, { min: 1.5, max: 9 }, { min: 1, max: 1e9 }]) assert.equal(cleanWordGoal(bad), null);
});

test('the form takes 1,000 and 1500, both or neither', () => {
  assert.deepEqual(readWordGoal('1,000', ' 1500 '), { goal: { min: 1000, max: 1500 } });
  assert.deepEqual(readWordGoal('', ''), { goal: null });
  for (const [a, b] of [['1000', ''], ['', '5'], ['a', '9'], ['1500', '1000']]) assert.deepEqual(readWordGoal(a, b), { error: 'wordGoalInvalid' });
});

test('progress says how far the work is', () => {
  const goal = { min: 1000, max: 1500 };
  assert.deepEqual(goalProgress(950, goal), { state: 'under', share: 0.95, label: '950 of 1,000 to 1,500 words', hint: '50 to go' });
  assert.deepEqual([1000, 1500].map((n) => goalProgress(n, goal).state), ['in', 'in']);
  assert.equal(goalProgress(1620, goal).hint, '120 over');
  assert.equal(goalProgress(5, null), null);
});
