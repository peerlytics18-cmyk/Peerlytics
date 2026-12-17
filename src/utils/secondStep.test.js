import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CODES, cleanCode, twoStepMessage, withSecondStep } from './secondStep.js';

const needs = async () => { throw Object.assign(new Error('mfa'), { code: 'auth/multi-factor-auth-required' }); };
const wrong = () => { throw Object.assign(new Error('x'), { code: 'auth/invalid-verification-code' }); };

test('a code is six digits, spaces allowed', () => {
  assert.equal(cleanCode(' 123 456 '), '123456');
  for (const bad of ['', '12345', '1234567', '12a456', null]) assert.equal(cleanCode(bad), null);
});

test('without a second step nothing is asked', async () => {
  assert.equal(await withSecondStep(async () => 'in', { askCode: () => assert.fail('asked') }), 'in');
});

test('it asks again after a wrong code and says why', async () => {
  const said = [];
  const typed = ['abc', '111111', '222222'];
  const out = await withSecondStep(needs, {
    askCode: async (m) => { said.push(m); return typed.shift(); },
    answer: async (err, code) => { assert.equal(err.code, 'auth/multi-factor-auth-required'); return code === '222222' ? 'in' : wrong(); },
  });
  assert.equal(out, 'in');
  assert.deepEqual(said, ['', 'Type the 6 digits from your app.', 'That code is not right. Wait for the next one and try again.']);
});

test('it stops after five wrong codes, when cancelled, and on any other error', async () => {
  let asked = 0;
  await assert.rejects(withSecondStep(needs, { askCode: async () => { asked += 1; return '111111'; }, answer: async () => wrong() }), { code: 'two-step/too-many' });
  assert.equal(asked, MAX_CODES);
  const cancel = Object.assign(new Error('c'), { code: 'two-step/cancelled' });
  await assert.rejects(withSecondStep(needs, { askCode: async () => { throw cancel; } }), cancel);
  await assert.rejects(withSecondStep(async () => { throw new Error('other'); }, { askCode: async () => '1' }), /other/);
  assert.equal(twoStepMessage(cancel), '');
  assert.match(twoStepMessage({ code: 'auth/operation-not-allowed' }), /not set up/);
});
