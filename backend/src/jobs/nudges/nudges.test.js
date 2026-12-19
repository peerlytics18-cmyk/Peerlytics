// PEER-60: the reminder three days before a deadline, on the fake Firestore.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFirestore } from '../deadlines/fakeFirestore.js';
import { runNudgeSweep } from './nudges.js';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const DAY = 24 * 3600_000;
const group = (more) => ({ locked: false, lecturerIds: ['lec'], memberIds: [], memberNames: {}, submittedToLecturers: [], courseId: 'c1', assignmentTitle: 'Essay', ...more });

function seed() {
  return fakeFirestore({
    'groups/g1': group({ name: 'Group 1', deadlineAt: new Date(NOW + 2 * DAY), memberIds: ['s1', 's2', 's3'], memberNames: { s1: 'Pema', s2: 'Dorji', s3: 'Karma' } }),
    'analytics/g1/members/s1': { edits: 12, timeSpent: 30 },
    'analytics/g1/members/s2': { edits: 0, timeSpent: 0 },
    // s3 has no analytics at all: not started either.
    'groups/later': group({ name: 'Later', deadlineAt: new Date(NOW + 5 * DAY), memberIds: ['s4'] }),
    'groups/done': group({ name: 'Done', deadlineAt: new Date(NOW + DAY), memberIds: ['s5'], submittedToLecturers: ['lec'] }),
    'groups/own': group({ name: 'Own', individual: true, deadlineAt: new Date(NOW + 3 * DAY - 1000), memberIds: ['s6'], memberNames: { s6: 'Sonam' } }),
  });
}

const inboxIds = async (db, uid) => (await db.collection('users').doc(uid).collection('notifications').get()).docs.map((d) => d.id);

test('students who have not started are reminded once; their lecturer is told how many', async () => {
  const db = seed();
  assert.deepEqual(await runNudgeSweep({ db, nowMs: NOW }), { students: 3, lecturers: 2 });
  const due = NOW + 2 * DAY;
  assert.deepEqual(await inboxIds(db, 's2'), [`nudge_g1_${due}`]);
  assert.deepEqual(await inboxIds(db, 's1'), []); // wrote already
  assert.deepEqual(await inboxIds(db, 's4'), []); // five days away
  assert.deepEqual(await inboxIds(db, 's5'), []); // handed in
  const s3 = (await db.collection('users').doc('s3').collection('notifications').doc(`nudge_g1_${due}`).get()).data();
  assert.equal(s3.message, `"Essay" is due in 2 days and you haven't started writing yet.`);
  assert.deepEqual(s3.link, { view: 'workspace', groupId: 'g1' });
  const lec = (await db.collection('users').doc('lec').collection('notifications').doc(`notstarted_g1_${due}`).get()).data();
  assert.equal(lec.message, `2 students in Group 1 haven't started "Essay" yet (due in 2 days).`);
  assert.deepEqual(lec.link, { view: 'course', courseId: 'c1' });
  const own = (await db.collection('users').doc('lec').collection('notifications').doc(`notstarted_own_${NOW + 3 * DAY - 1000}`).get()).data();
  assert.equal(own.message, `Sonam hasn't started "Essay" yet (due in 3 days).`);
  // The next hour: nothing new.
  assert.deepEqual(await runNudgeSweep({ db, nowMs: NOW + 3600_000 }), { students: 0, lecturers: 0 });
});

test('an extended deadline gets one new reminder', async () => {
  const db = seed();
  await runNudgeSweep({ db, nowMs: NOW });
  await db.collection('groups').doc('g1').update({ deadlineAt: new Date(NOW + 2.5 * DAY) });
  const again = await runNudgeSweep({ db, nowMs: NOW + 3600_000 });
  assert.equal(again.students, 2);
  assert.equal((await inboxIds(db, 's2')).length, 2);
});
