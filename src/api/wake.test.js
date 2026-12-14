import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetWakeForTests, wakeApi } from './wake.js';

test('PEER-43: the API is asked once per page load, and a failure is ignored', async () => {
  resetWakeForTests();
  let calls = 0;
  const failing = async () => { calls += 1; throw new Error('asleep'); };
  assert.equal(wakeApi(failing), true);
  assert.equal(wakeApi(failing), false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 1);
  resetWakeForTests();
  assert.equal(wakeApi(undefined), false);
});
