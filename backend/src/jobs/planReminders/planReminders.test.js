// PEER-72: reminders to an institution's admins before and after its plan ends, on the fake Firestore.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFirestore } from '../deadlines/fakeFirestore.js';
import { planEnding } from '../../email/templates.js';
import { planMessage, planStage, runPlanReminders } from './planReminders.js';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const DAY = 24 * 3600_000;
const SITE = 'https://peerlytics.example';

function seed(more = {}) {
  return fakeFirestore({
    'paymentSettings/current': { graceDays: 7 },
    'colleges/soon': { name: 'Soon College', adminUids: ['a1'] },
    'colleges/tomorrow': { name: 'Tomorrow College', adminUids: [] },
    'colleges/ended': { name: 'Ended College', adminUids: ['a3'] },
    'colleges/long': { name: 'Long Gone', adminUids: ['a4'] },
    'colleges/fine': { name: 'Fine College', adminUids: ['a5'] },
    'colleges/revoked': { name: 'Revoked College', adminUids: ['a6'] },
    'subscriptions/soon': { collegeName: 'Soon College', planName: 'Standard', status: 'active', endsAt: new Date(NOW + 5 * DAY) },
    'subscriptions/tomorrow': { collegeName: 'Tomorrow College', planName: 'Standard', status: 'active', endsAt: new Date(NOW + 20 * 3600_000) },
    'subscriptions/ended': { collegeName: 'Ended College', planName: 'Standard', status: 'active', endsAt: new Date(NOW - 2 * DAY) },
    'subscriptions/long': { collegeName: 'Long Gone', planName: 'Standard', status: 'active', endsAt: new Date(NOW - 30 * DAY) },
    'subscriptions/fine': { collegeName: 'Fine College', planName: 'Standard', status: 'active', endsAt: new Date(NOW + 60 * DAY) },
    'subscriptions/revoked': { collegeName: 'Revoked College', planName: 'Standard', status: 'revoked', endsAt: new Date(NOW + 2 * DAY) },
    'users/a1': { name: 'Admin One', email: 'a1@x.test', role: 'collegeAdmin', collegeId: 'soon' },
    // Not in adminUids, but a college admin there: told too.
    'users/a2': { name: 'Admin Two', email: 'a2@x.test', role: 'collegeAdmin', collegeId: 'tomorrow' },
    'users/l2': { name: 'Lecturer', email: 'l2@x.test', role: 'lecturer', collegeId: 'tomorrow' },
    'users/a3': { name: 'Admin Three', email: '', role: 'collegeAdmin', collegeId: 'ended' },
    ...more,
  });
}

const inboxIds = async (db, uid) => (await db.collection('users').doc(uid).collection('notifications').get()).docs.map((d) => d.id);

test('stages: a week, a day, ended in the last week, and nothing otherwise', () => {
  assert.equal(planStage(NOW + 8 * DAY, NOW), null);
  assert.equal(planStage(NOW + 7 * DAY, NOW), 'week');
  assert.equal(planStage(NOW + DAY, NOW), 'day');
  assert.equal(planStage(NOW, NOW), 'ended');
  assert.equal(planStage(NOW - 6 * DAY, NOW), 'ended');
  assert.equal(planStage(NOW - 7 * DAY, NOW), null);
  assert.equal(planStage(NaN, NOW), null);
});

test('each admin is told once per stage, with an email when there is an address', async () => {
  const db = seed();
  const sent = [];
  const mailer = { send: async (to, subject, text, html) => sent.push({ to, subject, text, html }) };
  assert.deepEqual(await runPlanReminders({ db, mailer, nowMs: NOW, site: SITE }), { notices: 3, emails: 2 });
  const soonEnd = NOW + 5 * DAY;
  assert.deepEqual(await inboxIds(db, 'a1'), [`plan_soon_${soonEnd}_week`]);
  assert.deepEqual(await inboxIds(db, 'a2'), [`plan_tomorrow_${NOW + 20 * 3600_000}_day`]);
  assert.deepEqual(await inboxIds(db, 'l2'), []); // lecturers are not told
  assert.deepEqual(await inboxIds(db, 'a3'), [`plan_ended_${NOW - 2 * DAY}_ended`]);
  for (const uid of ['a4', 'a5', 'a6']) assert.deepEqual(await inboxIds(db, uid), [], uid);
  const note = (await db.collection('users').doc('a1').collection('notifications').doc(`plan_soon_${soonEnd}_week`).get()).data();
  assert.equal(note.message, 'Standard ends on 25 December 2026. Renew it before then to keep lecturers working.');
  assert.deepEqual(note.link, { view: 'admin', screen: 'ca-plan' });
  assert.deepEqual(sent.map((m) => m.to).sort(), ['a1@x.test', 'a2@x.test']); // a3 has no address
  assert.equal(sent.find((m) => m.to === 'a2@x.test').subject, 'Standard for Tomorrow College ends tomorrow');

  // The next hour: nothing new.
  assert.deepEqual(await runPlanReminders({ db, mailer, nowMs: NOW + 3600_000, site: SITE }), { notices: 0, emails: 0 });
  assert.equal(sent.length, 2);
});

test('a renewal (a new end date) starts the reminders again', async () => {
  const db = seed();
  await runPlanReminders({ db, nowMs: NOW });
  await db.collection('subscriptions').doc('soon').set({ collegeName: 'Soon College', planName: 'Standard', status: 'active', endsAt: new Date(NOW + 370 * DAY) });
  assert.equal((await runPlanReminders({ db, nowMs: NOW + 364 * DAY })).notices >= 1, true);
  assert.ok((await inboxIds(db, 'a1')).includes(`plan_soon_${NOW + 370 * DAY}_week`));
});

test('without a mailer it still writes the notices; a failed email does not stop the others', async () => {
  const db = seed();
  assert.deepEqual(await runPlanReminders({ db, nowMs: NOW }), { notices: 3, emails: 0 });
  const db2 = seed();
  const lines = [];
  const mailer = { send: async (to) => { if (to === 'a1@x.test') throw new Error('Brevo said no'); } };
  assert.deepEqual(await runPlanReminders({ db: db2, mailer, nowMs: NOW, log: (l) => lines.push(l) }), { notices: 3, emails: 1 });
  assert.ok(lines.some((l) => l.includes('soon') && l.includes('Brevo said no')));
});

test('the ended message mentions the grace days, or says to renew when there are none', () => {
  const endsMs = Date.parse('2026-12-18T10:00:00Z');
  assert.equal(planMessage({ stage: 'ended', planName: 'Standard', endsMs, graceDays: 1 }), 'Standard ended on 18 December 2026. Lecturers keep working for 1 more day; renew before then.');
  assert.equal(planMessage({ stage: 'ended', planName: '', endsMs, graceDays: 0 }), 'Your plan ended on 18 December 2026. Renew it so lecturers can make assignments and use AI checks again.');
  assert.equal(planMessage({ stage: 'day', planName: 'Standard', endsMs, graceDays: 0 }), 'Standard ends tomorrow (18 December 2026). Renew it to keep lecturers working.');
});

test('the email escapes names and links to the site', () => {
  const evil = '<script>alert(1)</script>';
  const mail = planEnding({ name: evil, collegeName: evil, planName: 'Standard', stage: 'week', endsMs: NOW + 5 * DAY, graceDays: 7, site: SITE });
  assert.ok(!mail.html.includes('<script>alert'));
  assert.ok(mail.html.includes(`${SITE}/dashboard`));
  assert.match(mail.text, /Lecturers keep working for 7 days/);
  assert.match(mail.subject, /^Standard for .* ends on Friday,? 25 December 2026$/);
});
