// PEER-72/73: the hourly billing job on the fake Firestore: expiry, reminders before and after a
// subscription ends, warnings at 80% and 100% of the word pool, and stuck reservations.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFirestore } from '../deadlines/fakeFirestore.js';
import { planEnding, poolWarning } from '../../email/templates.js';
import { planMessage, planStage, poolMessage, poolStage, runPlanReminders } from './planReminders.js';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const DAY = 24 * 3600_000;
const SITE = 'https://peerlytics.example';

const sub = (collegeId, more) => ({
  kind: 'semester',
  collegeId,
  collegeName: `${collegeId} College`,
  plan: { id: 'p', name: 'Standard' },
  status: 'active',
  seats: 10,
  startsAt: new Date(NOW - 60 * DAY),
  endsAt: new Date(NOW + 60 * DAY),
  wordsTotal: 10_000,
  wordsUsed: 0,
  wordsReserved: 0,
  warned: { near: false, full: false },
  ...more,
});

function seed(more = {}) {
  return fakeFirestore({
    'colleges/soon': { name: 'Soon', adminUids: ['a1'] },
    'colleges/tomorrow': { name: 'Tomorrow', adminUids: [] },
    'colleges/ended': { name: 'Ended', adminUids: ['a3'] },
    'colleges/long': { name: 'Long gone', adminUids: ['a4'] },
    'colleges/fine': { name: 'Fine', adminUids: ['a5'] },
    'colleges/busy': { name: 'Busy', adminUids: ['a6'] },
    'subscriptions/s-soon': sub('soon', { endsAt: new Date(NOW + 5 * DAY) }),
    'subscriptions/s-tomorrow': sub('tomorrow', { endsAt: new Date(NOW + 20 * 3600_000) }),
    'subscriptions/s-ended': sub('ended', { endsAt: new Date(NOW - 2 * DAY) }), // still 'active': the job expires it
    'subscriptions/s-long': sub('long', { status: 'expired', endsAt: new Date(NOW - 30 * DAY) }),
    'subscriptions/s-fine': sub('fine'),
    'subscriptions/s-busy': sub('busy', { wordsUsed: 8_500 }),
    'subscriptions/s-pending': sub('busy', { status: 'pending', startsAt: new Date(NOW + 100 * DAY), endsAt: new Date(NOW + 105 * DAY) }),
    'subscriptions/old': { collegeId: 'fine', status: 'active', endsAt: new Date(NOW + DAY) }, // before PEER-73: ignored
    'users/a1': { name: 'Admin One', email: 'a1@x.test', role: 'collegeAdmin', collegeId: 'soon' },
    // Not in adminUids, but a college admin there: told too.
    'users/a2': { name: 'Admin Two', email: 'a2@x.test', role: 'collegeAdmin', collegeId: 'tomorrow' },
    'users/l2': { name: 'Lecturer', email: 'l2@x.test', role: 'lecturer', collegeId: 'tomorrow' },
    'users/a3': { name: 'Admin Three', email: '', role: 'collegeAdmin', collegeId: 'ended' },
    'users/a6': { name: 'Admin Six', email: 'a6@x.test', role: 'collegeAdmin', collegeId: 'busy' },
    ...more,
  });
}

const inboxIds = async (db, uid) => (await db.collection('users').doc(uid).collection('notifications').get()).docs.map((d) => d.id).sort();
const get = (db, path) => db.store.get(path);

test('AI spending notices are once per stage, limit and month for super admins', async () => {
  const pricing = { pangramUsdPer1000Words: 0.5, openaiInputUsdPer1M: 1, openaiOutputUsdPer1M: 2, monthlyCapUsd: 100 };
  const db = fakeFirestore({
    'aiPricing/current': pricing,
    'aiSpend/2026-12': { usd: 79 },
    'users/s1': { role: 'superAdmin', email: 's1@example.test' },
    'users/s2': { role: 'superAdmin', email: 's2@example.test' },
    'users/l1': { role: 'lecturer', email: 'l1@example.test' },
  });
  const sent = [];
  const mailer = { send: async (to) => sent.push(to) };
  const tick = () => runPlanReminders({ db, mailer, nowMs: NOW, site: SITE });
  assert.equal((await tick()).notices, 0);
  db.store.set('aiSpend/2026-12', { usd: 80 });
  assert.deepEqual([(await tick()).notices, sent.length], [2, 2]);
  assert.equal((await tick()).notices, 0);
  db.store.set('aiSpend/2026-12', { usd: 100 });
  assert.equal((await tick()).notices, 2);
  assert.equal((await tick()).emails, 0);
  db.store.set('aiPricing/current', { ...pricing, monthlyCapUsd: 125 });
  assert.equal((await tick()).notices, 2);
  assert.deepEqual(await inboxIds(db, 'l1'), []);
  assert.deepEqual(await inboxIds(db, 's1'), ['spend_2026-12_100_near', 'spend_2026-12_100_reached', 'spend_2026-12_125_near']);
  db.store.set('aiPricing/current', { ...pricing, monthlyCapUsd: null });
  assert.equal((await tick()).notices, 0);
  db.store.set('aiPricing/current', { monthlyCapUsd: 100 });
  assert.equal((await tick()).notices, 0);
  db.store.delete('aiPricing/current');
  assert.equal((await tick()).notices, 0);
});

test('stages: a week, a day, ended in the last week; pools at 80% and 100%', () => {
  assert.equal(planStage(NOW + 8 * DAY, NOW), null);
  assert.equal(planStage(NOW + 7 * DAY, NOW), 'week');
  assert.equal(planStage(NOW + DAY, NOW), 'day');
  assert.equal(planStage(NOW, NOW), 'ended');
  assert.equal(planStage(NOW - 7 * DAY, NOW), null);
  assert.equal(planStage(NaN, NOW), null);
  assert.deepEqual([0, 7_999, 8_000, 9_999, 10_000, 12_000].map((wordsUsed) => poolStage({ wordsTotal: 10_000, wordsUsed })), [null, null, 'near', 'near', 'full', 'full']);
  assert.equal(poolStage({ wordsTotal: 0, wordsUsed: 0 }), null);
});

test('one pass: expires what ended, tells each admin once per stage, by email when there is an address', async () => {
  const db = seed();
  const sent = [];
  const mailer = { send: async (to, subject) => sent.push({ to, subject }) };
  const out = await runPlanReminders({ db, mailer, nowMs: NOW, site: SITE });
  assert.deepEqual(out, { expired: 1, notices: 4, emails: 3, released: 0 });
  assert.equal(get(db, 'subscriptions/s-ended').status, 'expired');
  assert.equal(get(db, 'subscriptions/old').status, 'active'); // the old model is left alone
  assert.deepEqual(await inboxIds(db, 'a1'), [`plan_s-soon_${NOW + 5 * DAY}_week`]);
  assert.deepEqual(await inboxIds(db, 'a2'), [`plan_s-tomorrow_${NOW + 20 * 3600_000}_day`]);
  assert.deepEqual(await inboxIds(db, 'l2'), []); // lecturers are not told
  assert.deepEqual(await inboxIds(db, 'a3'), [`plan_s-ended_${NOW - 2 * DAY}_ended`]);
  assert.deepEqual(await inboxIds(db, 'a6'), ['pool_s-busy_10000_near']);
  for (const uid of ['a4', 'a5']) assert.deepEqual(await inboxIds(db, uid), [], uid);
  assert.equal(get(db, 'subscriptions/s-busy').warned.near, true);
  const note = get(db, `users/a1/notifications/plan_s-soon_${NOW + 5 * DAY}_week`);
  assert.equal(note.message, 'Standard ends on 25 December 2026. Ask Peerlytics to renew it before then to keep AI checks running.');
  assert.deepEqual(note.link, { view: 'admin', screen: 'ca-plan' });
  assert.deepEqual(sent.map((m) => m.to).sort(), ['a1@x.test', 'a2@x.test', 'a6@x.test']); // a3 has no address
  assert.equal(sent.find((m) => m.to === 'a6@x.test').subject, 'busy College has used 85% of its AI-check words');

  // The next hour: nothing new.
  assert.deepEqual(await runPlanReminders({ db, mailer, nowMs: NOW + 3600_000, site: SITE }), { expired: 0, notices: 0, emails: 0, released: 0 });
});

test('a full pool warns again; after a top-up the warnings can come back', async () => {
  const db = seed();
  await runPlanReminders({ db, nowMs: NOW });
  db.store.set('subscriptions/s-busy', { ...get(db, 'subscriptions/s-busy'), wordsUsed: 10_000 });
  await runPlanReminders({ db, nowMs: NOW + 3600_000 });
  assert.deepEqual(await inboxIds(db, 'a6'), ['pool_s-busy_10000_full', 'pool_s-busy_10000_near']);
  assert.match(get(db, 'users/a6/notifications/pool_s-busy_10000_full').message, /^All 10,000 AI-check words are used/);
  db.store.set('subscriptions/s-busy', { ...get(db, 'subscriptions/s-busy'), wordsTotal: 12_000 }); // a top-up: 83%
  await runPlanReminders({ db, nowMs: NOW + 7200_000 });
  assert.ok((await inboxIds(db, 'a6')).includes('pool_s-busy_12000_near'));
});

test('a renewal (a new end date) starts the date reminders again', async () => {
  const db = seed();
  await runPlanReminders({ db, nowMs: NOW });
  db.store.set('subscriptions/s-soon', { ...get(db, 'subscriptions/s-soon'), endsAt: new Date(NOW + 370 * DAY) });
  await runPlanReminders({ db, nowMs: NOW + 364 * DAY });
  assert.ok((await inboxIds(db, 'a1')).includes(`plan_s-soon_${NOW + 370 * DAY}_week`));
});

test('without a mailer it still writes the notices; a failed email does not stop the others', async () => {
  assert.equal((await runPlanReminders({ db: seed(), nowMs: NOW })).notices, 4);
  const lines = [];
  const mailer = { send: async (to) => { if (to === 'a1@x.test') throw new Error('Brevo said no'); } };
  const out = await runPlanReminders({ db: seed(), mailer, nowMs: NOW, log: (l) => lines.push(l) });
  assert.deepEqual([out.notices, out.emails], [4, 2]);
  assert.ok(lines.some((l) => l.includes('soon') && l.includes('Brevo said no')));
});

test('a reservation a crash left behind gives its words back after 15 minutes', async () => {
  const db = seed({
    'subscriptions/s-fine': sub('fine', { wordsReserved: 600, wordsUsed: 100 }),
    'subscriptions/s-fine/reservations/r1': { words: 400, status: 'reserved', expiresAtMs: NOW - 1 },
    'subscriptions/s-fine/reservations/r2': { words: 200, status: 'reserved', expiresAtMs: NOW + 60_000 }, // still being checked
  });
  assert.equal((await runPlanReminders({ db, nowMs: NOW })).released, 1);
  assert.equal(get(db, 'subscriptions/s-fine').wordsReserved, 200);
  assert.equal(get(db, 'subscriptions/s-fine/reservations/r1').status, 'released');
  assert.equal(get(db, 'subscriptions/s-fine/reservations/r2').status, 'reserved');
});

test('messages and emails', () => {
  const endsMs = Date.parse('2026-12-19T00:00:00Z'); // the last day is 18 December
  assert.equal(planMessage({ stage: 'ended', planName: 'Standard', endsMs }), 'Standard ended on 18 December 2026. AI checks have stopped; students can still write and hand in. Ask Peerlytics to renew it.');
  assert.equal(planMessage({ stage: 'day', planName: '', endsMs }), 'Your subscription ends tomorrow (18 December 2026). Ask Peerlytics to renew it to keep AI checks running.');
  assert.equal(poolMessage({ stage: 'near', sub: { wordsTotal: 10_000, wordsUsed: 8_100 } }), '81% of the AI-check words are used (1,900 of 10,000 left). Ask Peerlytics for a top-up if you will need more.');
  const evil = '<script>alert(1)</script>';
  const mail = planEnding({ name: evil, collegeName: evil, planName: 'Standard', stage: 'week', endsMs: NOW + 5 * DAY, site: SITE });
  assert.ok(!mail.html.includes('<script>alert'));
  assert.ok(mail.html.includes(`${SITE}/dashboard`));
  const pool = poolWarning({ name: evil, collegeName: evil, planName: 'Standard', stage: 'full', pool: { total: 10_000, used: 10_000, left: 0 }, site: SITE });
  assert.ok(!pool.html.includes('<script>alert'));
  assert.match(pool.text, /Work is still handed in, but without the AI check/);
});
