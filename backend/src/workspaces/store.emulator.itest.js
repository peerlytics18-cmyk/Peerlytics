// The free workspace limit against the Firestore emulator. Run from the repo root: npm run test:stores
import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { DAY_MS } from '../../../src/utils/billing.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createWorkspace } from './store.js';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) throw new Error('Run this through `npm run test:stores` so the emulator is up.');
const projectId = process.env.GCLOUD_PROJECT || 'demo-peerlytics';
const student = { uid: 'stu-1', role: 'student', email: 's@x.test', collegeId: null };
const lecturer = { uid: 'lec-1', role: 'lecturer', email: 'l@x.test', collegeId: 'cst' };
let db;

before(() => { ({ db } = getAdmin()); });
beforeEach(async () => {
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
  await db.doc('users/stu-1').set({ name: 'Student One' });
});

const make = (user, name, extra) => createWorkspace({ db, user, name, ...extra });

test('a free account gets two workspaces, and another one after deleting one', async () => {
  const first = await make(student, 'One');
  await make(student, 'Two');
  await assert.rejects(make(student, 'Three'), { code: 'FREE_LIMIT' });
  await db.doc(`groups/${first.id}`).delete();
  await make(student, 'Three');
});

test('two requests at once cannot both take the last place', async () => {
  await make(student, 'One');
  const results = await Promise.allSettled([make(student, 'Two'), make(student, 'Three')]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal((await db.collection('groups').where('ownerId', '==', 'stu-1').get()).size, 2);
});

test('workspaces someone else made do not count', async () => {
  for (const id of ['a', 'b', 'c']) await db.doc(`groups/${id}`).set({ memberIds: ['stu-1'], lecturerIds: [], assignmentId: 'as-1' });
  await make(student, 'Mine');
});

test('the workspace has its deadline timestamp, owner, size limit and first member', async () => {
  const deadline = new Date(Date.now() + DAY_MS).toISOString();
  const { id } = await make(student, 'Team', { deadline });
  const g = (await db.doc(`groups/${id}`).get()).data();
  assert.deepEqual([g.memberIds, g.lecturerIds, g.ownerId, g.maxPeople, g.locked, g.collegeId], [['stu-1'], [], 'stu-1', 5, false, null]);
  assert.equal(g.deadlineAt.toMillis(), Date.parse(deadline));
  assert.equal((await db.doc(`analytics/${id}/members/stu-1`).get()).get('name'), 'Student One');
  assert.equal((await db.doc('users/stu-1').get()).get('groupId'), id);
  await assert.rejects(make(student, 'Late', { deadline: new Date(Date.now() - 1000).toISOString() }), { code: 'DEADLINE_IN_PAST' });
});

test('a lecturer is unlimited only while their institution has a running subscription (PEER-73)', async () => {
  const at = (ms) => new Date(Date.now() + ms);
  await make(lecturer, 'One');
  await make(lecturer, 'Two');
  await assert.rejects(make(lecturer, 'Three'), { code: 'FREE_LIMIT' });
  await db.doc('subscriptions/s1').set({ kind: 'semester', collegeId: 'cst', status: 'pending', plan: { name: 'Semester' }, startsAt: at(-DAY_MS), endsAt: at(DAY_MS), seats: 10, studentsCounted: 0, wordsTotal: 10_000, wordsUsed: 0, wordsReserved: 0 });
  await assert.rejects(make(lecturer, 'Three'), { code: 'FREE_LIMIT' }, 'one nobody paid for is not enough');
  await db.doc('subscriptions/s1').update({ status: 'active' });
  const paid = await make(lecturer, 'Three');
  assert.deepEqual([paid.maxPeople, paid.memberIds, paid.lecturerIds, paid.collegeId], [10, [], ['lec-1'], 'cst']);
  await db.doc('subscriptions/s1').update({ endsAt: at(-DAY_MS) });
  await assert.rejects(make(lecturer, 'Four'), { code: 'FREE_LIMIT' });
});
