import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enableTwoStep, resetTwoStep } from './two-step.js';

test('enabling allows authenticator apps only', async () => {
  let sent;
  await enableTwoStep({ projectConfigManager: () => ({ updateProjectConfig: async (c) => { sent = c; } }) });
  assert.deepEqual(sent, { multiFactorConfig: { providerConfigs: [{ state: 'ENABLED', totpProviderConfig: { adjacentIntervals: 1 } }] } });
});

test('a reset removes the second step and ends sessions, and says when there was none', async () => {
  const calls = [];
  const auth = (factors) => ({
    getUser: async () => ({ multiFactor: factors && { enrolledFactors: factors } }),
    updateUser: async (uid, change) => calls.push([uid, change]),
    revokeRefreshTokens: async (uid) => calls.push([uid, 'revoked']),
  });
  assert.equal(await resetTwoStep(auth([{ uid: 'f1' }]), 'u1'), true);
  assert.deepEqual(calls, [['u1', { multiFactor: { enrolledFactors: null } }], ['u1', 'revoked']]);
  assert.equal(await resetTwoStep(auth(), 'u2'), false);
  assert.equal(calls.length, 2);
});
