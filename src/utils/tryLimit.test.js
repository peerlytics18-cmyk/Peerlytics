import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TRIES, WAIT_MS, triesLeftText, withTryLimit } from './tryLimit.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
};
const fail = (code) => async () => { throw Object.assign(new Error(code), { code }); };

test('five wrong passwords stop more tries for 15 minutes, for that account only', async () => {
  const store = memory();
  let at = 1_000_000;
  const o = { store, now: () => at };
  for (let i = 1; i < MAX_TRIES; i += 1) {
    await assert.rejects(withTryLimit('A@x.bt', fail('auth/invalid-credential'), o), (e) => e.triesLeft === MAX_TRIES - i);
  }
  await assert.rejects(withTryLimit('a@x.bt ', fail('auth/wrong-password'), o), { code: 'tries/wait', message: /Wait 15 minutes/ });
  let asked = false;
  await assert.rejects(withTryLimit('a@x.bt', async () => { asked = true; }, o), { code: 'tries/wait' });
  assert.equal(asked, false, 'nothing is sent while waiting');
  assert.equal(await withTryLimit('b@x.bt', async () => 'in', o), 'in');
  at += WAIT_MS;
  assert.equal(await withTryLimit('a@x.bt', async () => 'in', o), 'in');
});

test('a right password clears the count; a lost connection does not count', async () => {
  const o = { store: memory(), now: () => 5 };
  await assert.rejects(withTryLimit('a', fail('auth/wrong-password'), o));
  for (let i = 0; i < 9; i += 1) await assert.rejects(withTryLimit('a', fail('auth/network-request-failed'), o), { code: 'auth/network-request-failed' });
  await withTryLimit('a', async () => 1, o);
  await assert.rejects(withTryLimit('a', fail('auth/wrong-password'), o), (e) => e.triesLeft === 4);
});

test('it works without storage, and says how many tries are left only near the end', async () => {
  assert.equal(await withTryLimit('a', async () => 1, { store: null }), 1);
  assert.equal(triesLeftText({ triesLeft: 4 }), '');
  assert.equal(triesLeftText({ triesLeft: 2 }), ' 2 tries left.');
  assert.equal(triesLeftText({ triesLeft: 1 }), ' 1 try left.');
});
