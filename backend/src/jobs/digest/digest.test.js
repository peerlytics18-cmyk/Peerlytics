// PEER-61: the Monday email to lecturers, on the fake Firestore with a stub mailer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFirestore } from '../deadlines/fakeFirestore.js';
import { weeklyDigest } from '../../email/templates.js';
import { digestFor, isDigestTime, isEmptyDigest, runWeeklyDigest, weekOf } from './digest.js';

const NOW = Date.parse('2026-12-21T02:00:00Z'); // Monday 08:00 in Thimphu
const DAY = 24 * 3600_000;
const g = (more) => ({ lecturerIds: ['lec'], memberIds: [], submittedToLecturers: [], locked: false, assignmentTitle: 'Essay', courseCode: 'ENG101', ...more });

function seed(extra = {}) {
  return fakeFirestore({
    'users/lec': { role: 'lecturer', name: 'Dr Tashi', email: 'tashi@x.bt' },
    'users/off': { role: 'lecturer', name: 'Off', email: 'off@x.bt', weeklyDigest: false },
    'users/idle': { role: 'lecturer', name: 'Idle', email: 'idle@x.bt' },
    'users/stu': { role: 'student', email: 's@x.bt' },
    // Handed in two days ago, one of two students graded, not released.
    'groups/g1': g({ name: 'Group 1', memberIds: ['a', 'b'], submittedToLecturers: ['lec'], gradesReleased: false, submission: { at: new Date(NOW - 2 * DAY) } }),
    'groups/g1/grades/a': { grade: 7 },
    // Handed in a month ago, all graded, not released.
    'groups/g2': g({ name: 'Group 2', memberIds: ['c'], submittedToLecturers: ['lec'], gradesReleased: false, submission: { at: new Date(NOW - 30 * DAY) } }),
    'groups/g2/grades/c': { grade: 5 },
    // Due this week, two groups of one assignment; one empty group is left out.
    'groups/g3': g({ name: 'Group 3', assignmentId: 'as2', assignmentTitle: 'Lab', memberIds: ['d'], deadlineAt: new Date(NOW + 3 * DAY) }),
    'groups/g4': g({ name: 'Group 4', assignmentId: 'as2', assignmentTitle: 'Lab', memberIds: ['e'], deadlineAt: new Date(NOW + 2 * DAY) }),
    'groups/g5': g({ name: 'Group 5', assignmentId: 'as2', assignmentTitle: 'Lab', deadlineAt: new Date(NOW + 2 * DAY) }),
    'groups/g6': g({ name: 'Later', assignmentId: 'as3', memberIds: ['f'], deadlineAt: new Date(NOW + 10 * DAY) }),
    'groups/off1': g({ lecturerIds: ['off'], memberIds: ['x'], submittedToLecturers: ['off'], gradesReleased: false, submission: { at: new Date(NOW - DAY) } }),
    ...extra,
  });
}

test('the email may go out on Monday from 08:00 local time until midnight', () => {
  const at = (iso) => isDigestTime(Date.parse(iso), 'Asia/Thimphu'); // UTC+6
  assert.equal(at('2026-12-21T01:59:00Z'), false); // Monday 07:59
  assert.equal(at('2026-12-21T02:00:00Z'), true); // Monday 08:00
  assert.equal(at('2026-12-21T17:30:00Z'), true); // Monday 23:30
  assert.equal(at('2026-12-21T18:00:00Z'), false); // Tuesday 00:00
  assert.equal(at('2026-12-20T10:00:00Z'), false); // Sunday
});

test('a late wake-up on Monday still sends the week’s email, once', async () => {
  const db = seed();
  const sent = [];
  const mailer = { send: async (to) => { sent.push(to); } };
  // Asleep at 08:00; woken at 13:20, then the 14:00 hour.
  assert.equal(await runWeeklyDigest({ db, mailer, nowMs: NOW + 5 * 3600_000 + 20 * 60_000 }), 1);
  assert.equal(await runWeeklyDigest({ db, mailer, nowMs: NOW + 6 * 3600_000 }), 0);
  assert.deepEqual(sent, ['tashi@x.bt']);
});

test('a week is named by its Monday', () => {
  assert.equal(weekOf(NOW), '2026-12-21');
  assert.equal(weekOf(Date.parse('2026-12-27T23:00:00Z')), '2026-12-21');
});

test('the digest counts hand-ins, grades to do, releases and this week’s deadlines', async () => {
  const d = await digestFor(seed(), 'lec', NOW);
  assert.deepEqual({ ...d, upcoming: d.upcoming.map((u) => [u.title, u.groups, u.at]) }, {
    handedIn: 1, waitingGrade: 1, waitingRelease: 1, upcoming: [['Lab', 2, NOW + 2 * DAY]],
  });
  const { subject, text, html } = weeklyDigest({ name: 'Dr Tashi', digest: d, when: () => 'Wed 23 Dec, 08:00', site: 'https://peerlytics.example' });
  assert.equal(subject, 'Your week in Peerlytics');
  assert.match(text, /Handed in last week: 1 group\n/);
  assert.match(text, /Students waiting for a grade: 1/);
  assert.match(text, /- ENG101: Lab \(Wed 23 Dec, 08:00 · 2 groups\)/);
  assert.match(text, /Turn it off in Settings → Notifications/);
  assert.match(html, /href="https:\/\/peerlytics\.example\/dashboard"/);
  assert.ok(isEmptyDigest(await digestFor(seed(), 'idle', NOW)));
});

test('one email per lecturer per week; never to those who turned it off or have nothing', async () => {
  const db = seed();
  const sent = [];
  const mailer = { send: async (to, subject) => { sent.push([to, subject]); } };
  assert.equal(await runWeeklyDigest({ db, mailer, nowMs: NOW }), 1);
  assert.deepEqual(sent, [['tashi@x.bt', 'Your week in Peerlytics']]);
  assert.equal(await runWeeklyDigest({ db, mailer, nowMs: NOW + 3600_000 }), 0);
  assert.equal(sent.length, 1);
});

test('a failed send is tried again next time', async () => {
  const db = seed();
  let fail = true;
  const mailer = { send: async () => { if (fail) throw Object.assign(new Error('smtp down'), { code: 'ECONNECTION' }); } };
  assert.equal(await runWeeklyDigest({ db, mailer, nowMs: NOW }), 0);
  fail = false;
  assert.equal(await runWeeklyDigest({ db, mailer, nowMs: NOW + 60_000 }), 1);
});
