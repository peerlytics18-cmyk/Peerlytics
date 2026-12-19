// PEER-57: the backup check on the Auth and Firestore emulators. Two demo projects stand in for
// the live data and the copy: what is read from one is written into the other and comes back the
// same. Run by `npm run test:auth` inside firebase emulators:exec.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GeoPoint, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { dumpAll } from './dump.js';
import { runCheck } from './verify.js';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Run inside firebase emulators:exec --only auth,firestore.');

const app = (name) => {
  const a = initializeApp({ projectId: `demo-${name}` }, name);
  return { db: getFirestore(a), auth: getAuth(a) };
};
const publicKeyPem = fs.readFileSync(new URL('./backup-public-key.pem', import.meta.url), 'utf8');

test('PEER-57: a dump restored into another project reads back the same', async () => {
  const live = app(`check-live-${Date.now()}`);
  const copy = app(`check-copy-${Date.now()}`);
  await live.db.doc('users/a').set({ name: 'Pema', at: new Timestamp(1700000000, 5), place: new GeoPoint(27.5, 90.4), tags: ['x', { deep: true }] });
  await live.db.doc('users/a/notifications/n1').set({ read: false, link: live.db.doc('groups/g1') });
  await live.db.doc('groups/g1/files/f1').set({ name: 'Essay', bytes: Buffer.from('hi') }); // groups/g1 itself is missing
  await live.auth.createUser({ uid: 'a', email: 'a@check.test', emailVerified: true, displayName: 'Pema' });
  await live.auth.setCustomUserClaims('a', { role: 'student' });

  const before = await dumpAll(live);
  assert.deepEqual([before.docs, before.accounts], [3, 1]);
  const { result, cryptoOk, summary } = await runCheck({ liveText: before.text, copy, publicKeyPem, testKeyBits: 2048 });
  assert.equal(cryptoOk, true);
  assert.deepEqual(result, { same: true, docs: 3, accounts: 1, missing: 0, extra: 0, changed: 0, where: [] }, summary);

  // A copy that already holds something else is reported, without naming documents.
  const dirty = app(`check-dirty-${Date.now()}`);
  await dirty.db.doc('reports/r1').set({ x: 1 });
  const second = await runCheck({ liveText: before.text, copy: dirty, publicKeyPem, testKeyBits: 2048 });
  assert.deepEqual([second.result.same, second.result.extra, second.result.where], [false, 1, ['reports']]);
  assert.match(second.summary, /^Backup check FAILED/);
});
