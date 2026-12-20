// The billing store against the Firebase Auth and Firestore emulators. Run from the repo root:
// npm run test:billing (firebase emulators:exec sets the *_EMULATOR_HOST variables).
import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { DAY_MS, toMillis } from '../../../src/utils/billing.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createBillingStore } from './store.js';
import { reserveChecks, settleChecks } from './usage.js';

process.env.FLAG_AI_CHECKS_AVAILABLE = 'true'; // off by default

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error('Run this through `npm run test:billing` so the emulators are up.');
}
const projectId = process.env.GCLOUD_PROJECT || 'demo-peerlytics';
const NOW = Date.UTC(2026, 10, 15, 12);

let db;
let auth;
let mails;
let store;
const actor = { uid: 'super-1', email: 'super@x.test', name: 'Super One' };

async function clearFirestore() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
}

async function clearAuth() {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
}

async function auditActions() {
  const snap = await db.collection('auditLog').get();
  return snap.docs.map((d) => d.data()).sort((a, b) => toMillis(a.at) - toMillis(b.at)).map((e) => e.action);
}

async function setUp() {
  await Promise.all([clearFirestore(), clearAuth()]);
  mails = [];
  store = createBillingStore({ db, auth, now: () => NOW, mailer: { send: async (to, subject) => mails.push({ to, subject }) } });
  await db.doc('colleges/cst').set({ name: 'College of Science and Technology', emailDomain: 'cst.edu.bt', adminUids: ['ca-1'] });
  await db.doc('plans/college20').set({ name: 'College · 20 seats', price: 25000, days: 365, seats: 2, students: 400, aiPerMonth: 4000, hidden: false });
  await db.doc('users/ca-1').set({ name: 'College Admin', email: 'ca@cst.edu.bt', role: 'collegeAdmin', collegeId: 'cst' });
}

async function pendingPayment(overrides = {}) {
  const { id } = await store.submitPayment(
    'cst',
    { uid: 'ca-1', name: 'College Admin', email: 'ca@cst.edu.bt' },
    { planId: 'college20', reference: 'PL-7KQD', journalNo: 'JN84111520', amount: 25000, method: 'mBoB (Bank of Bhutan)', paidOn: '2026-11-05', ...overrides }
  );
  return id;
}

before(() => {
  const admin = getAdmin();
  assert.ok(admin, 'Admin SDK should start against the emulator');
  ({ db, auth } = admin);
});

describe('payments', () => {
  beforeEach(setUp);

  test('submit, approve: the subscription starts now and the audit log records both', async () => {
    const id = await pendingPayment();
    const out = await store.approvePayment(id, actor);
    assert.equal(out.startsAt, NOW);
    assert.equal(out.endsAt, NOW + 365 * DAY_MS);
    const sub = (await db.doc('subscriptions/cst').get()).data();
    assert.equal(sub.status, 'active');
    assert.deepEqual([sub.seats, sub.students, sub.aiPerMonth], [2, 400, 4000]);
    assert.equal(toMillis(sub.endsAt), NOW + 365 * DAY_MS);
    const pay = (await db.doc(`payments/${id}`).get()).data();
    assert.equal(pay.status, 'approved');
    assert.equal(pay.reviewedBy, 'super-1');
    assert.deepEqual(await auditActions(), ['Payment sent for checking', 'Payment approved']);
    const notes = await db.collection('users/ca-1/notifications').get();
    assert.equal(notes.size, 1);
    // PEER-38: the kind, who approved it and where it leads.
    assert.deepEqual(
      (({ type, actorUid, link, read }) => ({ type, actorUid, link, read }))(notes.docs[0].data()),
      { type: 'payment', actorUid: 'super-1', link: { view: 'admin', screen: 'ca-plan' }, read: false }
    );
  });

  test('a renewal is added to the end of the running period', async () => {
    await db.doc('subscriptions/cst').set({ collegeId: 'cst', collegeName: 'CST', planName: 'x', status: 'active', startsAt: new Date(NOW - DAY_MS), endsAt: new Date(NOW + 10 * DAY_MS), seats: 2 });
    const out = await store.approvePayment(await pendingPayment(), actor);
    assert.equal(out.startsAt, NOW + 10 * DAY_MS);
  });

  test('the payment keeps the price it was sent with, even if the plan changes', async () => {
    const id = await pendingPayment();
    await store.updatePlan('college20', { name: 'College · 20 seats', price: 30000, days: 365, seats: 2, students: 400, aiPerMonth: 4000, hidden: false }, actor);
    assert.equal((await db.doc(`payments/${id}`).get()).get('plan').price, 25000);
    assert.equal(await store.approvePayment(id, actor).then((o) => o.endsAt), NOW + 365 * DAY_MS);
  });

  test('reject needs a pending payment and records the reason', async () => {
    const id = await pendingPayment();
    await store.rejectPayment(id, 'Amount in statement does not match.', actor);
    const pay = (await db.doc(`payments/${id}`).get()).data();
    assert.equal(pay.status, 'rejected');
    assert.equal(pay.reason, 'Amount in statement does not match.');
    await assert.rejects(store.approvePayment(id, actor), { code: 'ALREADY_REVIEWED' });
    assert.equal((await db.doc('subscriptions/cst').get()).exists, false);
  });

  test('submit refuses a wrong amount, a second pending payment and a reused journal', async () => {
    await assert.rejects(pendingPayment({ amount: 100 }), { code: 'AMOUNT_MISMATCH' });
    await assert.rejects(pendingPayment({ paidOn: '2027-01-01' }), { code: 'DATE_IN_FUTURE' });
    const id = await pendingPayment();
    await assert.rejects(pendingPayment({ journalNo: 'JN99999999' }), { code: 'PAYMENT_PENDING' });
    await store.rejectPayment(id, 'Duplicate of an earlier payment.', actor);
    await assert.rejects(pendingPayment(), { code: 'DUPLICATE_JOURNAL' });
  });

  test('PEER-37: a plan nobody used can be deleted; one that was paid for stays', async () => {
    const { id } = await store.createPlan({ name: 'Typo plan', price: 1, days: 30, seats: 1, students: 1, aiPerMonth: 0, hidden: true }, actor);
    await store.deletePlan(id, actor);
    assert.equal((await db.doc(`plans/${id}`).get()).exists, false);
    await assert.rejects(store.deletePlan(id, actor), { code: 'NOT_FOUND' });
    await pendingPayment();
    await assert.rejects(store.deletePlan('college20', actor), { code: 'PLAN_IN_USE' });
    assert.deepEqual((await auditActions()).filter((a) => a.startsWith('Plan')), ['Plan created', 'Plan deleted']);
  });

  test('PEER-38: every super admin is told when a payment comes in', async () => {
    await db.doc('users/super-1').set({ name: 'Super', role: 'superAdmin' });
    await db.doc('users/super-2').set({ name: 'Super Two', role: 'superAdmin' });
    await pendingPayment();
    for (const uid of ['super-1', 'super-2']) {
      const [note] = (await db.collection(`users/${uid}/notifications`).get()).docs.map((d) => d.data());
      assert.deepEqual([note.type, note.actorName, note.link], ['request', 'College Admin', { view: 'admin', screen: 'sa-queue' }]);
      assert.match(note.message, /JN84111520/);
    }
    assert.equal((await db.collection('users/ca-1/notifications').get()).size, 0, 'the payer is not told about their own payment');
  });

  test('a hidden plan cannot be bought', async () => {
    await db.doc('plans/college20').update({ hidden: true });
    await assert.rejects(pendingPayment(), { code: 'PLAN_NOT_FOUND' });
  });
});

describe('subscriptions', () => {
  beforeEach(setUp);

  test('grant, extend and revoke, each with an audit entry', async () => {
    const granted = await store.grant({ collegeId: 'cst', planId: 'college20', days: 14, reason: 'Pilot' }, actor);
    assert.equal(granted.endsAt, NOW + 14 * DAY_MS);
    const extended = await store.extend('cst', undefined, actor);
    assert.equal(extended.endsAt, NOW + 44 * DAY_MS);
    await store.revoke('cst', 'Refunded', actor);
    assert.equal((await db.doc('subscriptions/cst').get()).get('status'), 'revoked');
    await assert.rejects(store.extend('cst', undefined, actor), { code: 'REVOKED' });
    assert.deepEqual(await auditActions(), ['Manual grant', 'Extended 30 days', 'Subscription revoked']);
  });
});

describe('college admin', () => {
  beforeEach(setUp);

  async function lecturer(uid, email, extra = {}) {
    await db.doc(`users/${uid}`).set({ name: uid, email, role: 'lecturer', ...extra });
    await auth.createUser({ uid, email });
  }

  test('only lecturers who joined the college are listed; an address at its domain is not enough', async () => {
    await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
    await lecturer('le-2', 'two@cst.edu.bt');
    await lecturer('le-3', 'three@other.edu.bt', { collegeId: 'other' });
    await db.doc('users/st-1').set({ name: 'S', email: 's@cst.edu.bt', role: 'student' });
    const { lecturers } = await store.lecturers('cst');
    assert.deepEqual(lecturers.map((l) => l.uid), ['le-1']);
  });

  test('seats need an active plan and stop at the plan limit', async () => {
    for (const [uid, name] of [['le-1', 'one'], ['le-2', 'two'], ['le-3', 'three']]) await lecturer(uid, `${name}@cst.edu.bt`, { collegeId: 'cst' });
    await assert.rejects(store.assignSeat('cst', 'le-1', actor), { code: 'NO_ACTIVE_PLAN' });
    await store.grant({ collegeId: 'cst', planId: 'college20', days: 30, reason: 'Pilot' }, actor);
    await store.assignSeat('cst', 'le-1', actor);
    await store.assignSeat('cst', 'le-2', actor);
    await assert.rejects(store.assignSeat('cst', 'le-3', actor), { code: 'NO_FREE_SEATS' });
    await store.removeSeat('cst', 'le-1', actor);
    await store.assignSeat('cst', 'le-3', actor);
  });

  test('two admins giving the last seat at once fill it once', async () => {
    await store.grant({ collegeId: 'cst', planId: 'college20', days: 30, reason: 'Pilot' }, actor);
    for (const [uid, name] of [['le-1', 'one'], ['le-2', 'two'], ['le-3', 'three']]) await lecturer(uid, `${name}@cst.edu.bt`, { collegeId: 'cst' });
    await store.assignSeat('cst', 'le-1', actor);
    const results = await Promise.allSettled([store.assignSeat('cst', 'le-2', actor), store.assignSeat('cst', 'le-3', actor)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'NO_FREE_SEATS');
    assert.equal((await db.collection('colleges/cst/seats').get()).size, 2);
  });

  test('a lecturer from another college cannot get a seat', async () => {
    await store.grant({ collegeId: 'cst', planId: 'college20', days: 30, reason: 'Pilot' }, actor);
    await lecturer('le-9', 'nine@cst.edu.bt'); // right domain, never joined
    await assert.rejects(store.assignSeat('cst', 'le-9', actor), { code: 'NOT_AT_COLLEGE' });
  });

  test('invites only go to the college domain', async () => {
    await assert.rejects(store.invite('cst', 'x@gmail.com', actor), { code: 'WRONG_DOMAIN' });
    const out = await store.invite('cst', 'new@cst.edu.bt', actor);
    assert.equal(out.emailed, true);
    assert.deepEqual(mails.map((m) => m.to), ['new@cst.edu.bt']);
    const { invites } = await store.lecturers('cst');
    assert.deepEqual(invites.map((i) => [i.email, i.emailed]), [['new@cst.edu.bt', true]]);
  });

  test('an institution without a domain invites any address; one address has one open invitation', async () => {
    const { id } = await store.createCollege({ name: 'Yangchenphug HSS', type: 'school' }, actor);
    assert.deepEqual((await db.doc(`colleges/${id}`).get()).get('type'), 'school');
    await store.invite(id, 'teacher@cst.edu.bt', actor);
    await assert.rejects(store.invite('cst', 'teacher@cst.edu.bt', actor), { code: 'INVITED_ELSEWHERE' });
    await assert.rejects(store.withdrawInvite('cst', 'teacher@cst.edu.bt', actor), { code: 'NOT_FOUND' });
    await store.withdrawInvite(id, 'teacher@cst.edu.bt', actor);
    await store.invite('cst', 'teacher@cst.edu.bt', actor);
  });

  test('admins and people who already teach somewhere are not invited', async () => {
    const account = async (uid, claims) => {
      await auth.createUser({ uid, email: `${uid}@cst.edu.bt` });
      await auth.setCustomUserClaims(uid, claims);
      return store.invite('cst', `${uid}@cst.edu.bt`, actor);
    };
    await assert.rejects(account('boss', { role: 'collegeAdmin', collegeId: 'other' }), { code: 'IS_ADMIN' });
    await assert.rejects(account('here', { role: 'lecturer', collegeId: 'cst' }), { code: 'ALREADY_LECTURER' });
    await assert.rejects(account('there', { role: 'lecturer', collegeId: 'other' }), { code: 'AT_ANOTHER_COLLEGE' });
    await account('stud', { role: 'student', collegeId: null });
  });

  test('removing a lecturer takes the seat and the role, and only at their own college', async () => {
    await store.grant({ collegeId: 'cst', planId: 'college20', days: 30, reason: 'Pilot' }, actor);
    await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
    await store.assignSeat('cst', 'le-1', actor);
    await db.doc('colleges/other').set({ name: 'Other' });
    await assert.rejects(store.removeLecturer('other', 'le-1', actor), { code: 'LECTURER_NOT_FOUND' });
    await store.removeLecturer('cst', 'le-1', actor);
    assert.deepEqual((await auth.getUser('le-1')).customClaims, { role: 'student', collegeId: null });
    assert.equal((await db.doc('colleges/cst/seats/le-1').get()).exists, false);
    assert.deepEqual((await store.lecturers('cst')).lecturers, []);
  });

  test('PEER-41: modules with their class, assignments and groups; other workspaces apart; names and counts only', async () => {
    await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
    await db.doc('classes/c1').set({ name: '4IT', collegeId: 'cst', lecturerIds: ['le-1'], lecturers: [], studentCount: 30 });
    await db.doc('courses/m1').set({ classId: 'c1', code: 'CTE412', title: 'Project', lecturerIds: ['le-1'], ownerId: 'le-1' });
    await db.doc('courses/m2').set({ classId: 'c1', code: 'CTE300', title: 'Left behind', lecturerIds: ['gone'], ownerId: 'gone' });
    await db.doc('assignments/a1').set({ courseId: 'm1', title: 'Report', deadline: new Date(NOW + 5 * DAY_MS) });
    await db.doc('assignments/a0').set({ courseId: 'm1', title: 'Old', deadline: new Date(NOW - DAY_MS) });
    await db.doc('groups/g1').set({ name: 'Group 1', courseId: 'm1', assignmentId: 'a1', lecturerIds: ['le-1'], memberIds: ['a', 'b'], submittedToLecturers: ['le-1'] });
    await db.doc('groups/g2').set({ name: 'Group 2', courseId: 'm1', assignmentId: 'a1', lecturerIds: ['le-1'], memberIds: [] });
    await db.doc('groups/own').set({ name: 'Reading club', lecturerIds: ['le-1'], memberIds: ['c'], deadline: '2027-01-01T10:00' });
    await db.doc('groups/x').set({ name: 'Elsewhere', lecturerIds: ['someone'], memberIds: ['c'] });
    const { modules, workspaces } = await store.courses('cst');
    assert.deepEqual(modules, [
      { id: 'm2', code: 'CTE300', title: 'Left behind', className: '4IT', lecturers: [], orphaned: true, students: 30, assignments: 0, groups: 0, handedIn: 0, nextDeadline: null, covered: false },
      { id: 'm1', code: 'CTE412', title: 'Project', className: '4IT', lecturers: ['le-1'], orphaned: false, students: 30, assignments: 2, groups: 2, handedIn: 1, nextDeadline: NOW + 5 * DAY_MS, covered: false },
    ]);
    assert.deepEqual(workspaces.map((w) => [w.name, w.students]), [['Reading club', 1]]);
    assert.equal((await store.overview('cst')).courses, 2);
    assert.equal((await store.lecturers('cst')).lecturers[0].courses, 1, 'modules taught, not groups');
  });

  describe('AI checks', () => {
    const group = { collegeId: 'cst', lecturerIds: ['le-1'], assignmentId: 'as-1' };
    const words = (n) => 'word '.repeat(n);
    const reserve = (text, extra = {}) => reserveChecks({ db, group, text, now: NOW, ...extra });
    const plan = (data) => db.doc('subscriptions/cst').set({ status: 'active', startsAt: new Date(NOW - DAY_MS), endsAt: new Date(NOW + DAY_MS), students: 2, aiPerMonth: 4, ...data });

    test('longer work costs more, and the month stops exactly at the limit', async () => {
      await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
      await plan();
      assert.equal((await reserve(words(2000))).checks, 1);
      assert.equal((await reserve(words(2001))).checks, 2);
      assert.deepEqual(await reserve(words(2001)), { checks: 0, reason: 'AI_LIMIT' });
      assert.equal((await reserve(words(10))).checks, 1);
      const use = await store.usage('cst', { from: '2026-11' });
      assert.deepEqual([use.checks, use.planMonth.checks, use.limit], [4, 4, 4]);
      assert.deepEqual(use.byLecturer, [{ uid: 'le-1', name: 'le-1', count: 4 }]);
      assert.deepEqual(await reserve(words(10), { now: NOW + 20 * DAY_MS }), { checks: 0, reason: 'PLAN_ENDED' });
    });

    test('requests at the same moment never go over the limit', async () => {
      await plan();
      const all = await Promise.all(Array.from({ length: 8 }, () => reserve('a short text')));
      assert.equal(all.reduce((n, r) => n + r.checks, 0), 4);
    });

    test('checks come back when no service answered', async () => {
      await plan();
      await settleChecks({ db, group, ...(await reserve(words(3000))), aiUsed: false, now: NOW });
      await settleChecks({ db, group, ...(await reserve('a short text')), aiUsed: true, now: NOW });
      const use = await store.usage('cst', { from: '2026-11' });
      assert.deepEqual([use.checks, use.planMonth.checks, use.checked, use.unchecked], [1, 1, 1, 1]);
    });

    test('usage over several months adds up, and keeps each month and lecturer apart (PEER-51)', async () => {
      await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
      const month = (key, data) => db.doc(`usage/cst/months/${key}`).set(data);
      await month('2026-08', { checks: 50, byLecturer: { 'le-1': 50 } });
      await month('2026-09', { checks: 3, checked: 2, unchecked: 1, byLecturer: { 'le-1': 3, gone: 0 } });
      await month('2026-11', { checks: 5, checked: 4, byLecturer: { 'le-1': 1, gone: 4 } });
      const use = await store.usage('cst', { from: '2026-09', to: '2026-11' });
      assert.deepEqual([use.checks, use.checked, use.unchecked], [8, 6, 1]);
      assert.deepEqual(use.byLecturer.map((l) => [l.uid, l.name, l.count]).sort(), [['gone', 'Former lecturer', 4], ['le-1', 'le-1', 4]]);
      assert.deepEqual(use.byMonth.map((m) => [m.month, m.checks, m.byLecturer]), [
        ['2026-09', 3, { 'le-1': 3 }],
        ['2026-10', 0, {}],
        ['2026-11', 5, { 'le-1': 1, gone: 4 }],
      ]);
    });

    test('a 30-day plan has its checks once, also across two calendar months; renewing gives new ones', async () => {
      const startsAt = new Date(NOW);
      await plan({ startsAt, endsAt: new Date(NOW + 30 * DAY_MS), aiPerMonth: 1 });
      assert.equal((await reserve('a short text')).checks, 1);
      const later = { now: NOW + 25 * DAY_MS }; // December by then
      assert.equal((await reserve('a short text', later)).reason, 'AI_LIMIT');
      await plan({ startsAt, endsAt: new Date(NOW + 60 * DAY_MS), aiPerMonth: 1 });
      assert.equal((await reserve('a short text', later)).reason, 'AI_LIMIT');
      assert.equal((await reserve('a short text', { now: NOW + 31 * DAY_MS })).checks, 1);
    });

    test('none without a plan, over the budget, or for a free workspace', async () => {
      assert.equal((await reserve('a short text')).reason, 'PLAN_ENDED');
      await plan({ status: 'revoked' });
      assert.equal((await reserve('a short text')).reason, 'PLAN_ENDED');
      await plan();
      assert.equal((await reserve(words(4001), { budget: 2 })).reason, 'TOO_LONG');
      assert.equal((await reserve('a short text', { group: { collegeId: null } })).checks, 0);
    });

    test('students in a workspace the lecturer filled by hand take places too', async () => {
      await plan();
      const own = { collegeId: 'cst', lecturerIds: ['le-1'], memberIds: ['s1', 's2', 'le-1'] };
      assert.equal((await reserve('a short text', { group: own })).checks, 1);
      assert.equal((await reserve('a short text', { group: { ...own, memberIds: ['s1', 's3'] } })).reason, 'STUDENT_LIMIT');
      assert.equal((await reserve('a short text', { group: { ...own, memberIds: ['s2'] } })).checks, 1);
      const use = await store.usage('cst', { from: '2026-11' });
      assert.deepEqual([use.students, use.studentLimit, use.checks], [2, 2, 2]);
    });
  });
});

describe('registering an institution', () => {
  beforeEach(setUp);
  const form = { type: 'school', name: 'Yangchenphug HSS', emailDomain: 'yhss.edu.bt', position: 'Principal', lecturers: 40, students: 900, note: '' };
  const asker = { uid: 'ask-1', email: 'head@yhss.edu.bt' };
  const request = async () => (await db.doc('collegeRequests/ask-1').get()).data();
  const account = async (claims = { role: 'student', collegeId: null }) => {
    await auth.createUser({ uid: asker.uid, email: asker.email });
    await auth.setCustomUserClaims(asker.uid, claims);
  };

  test('approved: the institution exists, its domain is held and the person runs it', async () => {
    await account();
    await store.requestCollege(asker, form);
    await assert.rejects(store.requestCollege(asker, form), { code: 'REQUEST_PENDING' });
    const { collegeId } = await store.approveRequest(asker.uid, actor);
    const college = (await db.doc(`colleges/${collegeId}`).get()).data();
    assert.deepEqual([college.name, college.type, college.adminUids], ['Yangchenphug HSS', 'school', ['ask-1']]);
    assert.deepEqual((await auth.getUser('ask-1')).customClaims, { role: 'collegeAdmin', collegeId });
    assert.equal((await request()).status, 'approved');
    assert.equal(mails.at(-1).to, asker.email);
    await assert.rejects(store.approveRequest(asker.uid, actor), { code: 'HAS_OTHER_ROLE' });
    await assert.rejects(store.createCollege({ name: 'Copy', emailDomain: 'yhss.edu.bt' }, actor), { code: 'DOMAIN_TAKEN' });
  });

  test('two approvals at the same moment make one institution', async () => {
    await account();
    await store.requestCollege(asker, form);
    const results = await Promise.allSettled([store.approveRequest(asker.uid, actor), store.approveRequest(asker.uid, actor)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await db.collection('colleges').where('name', '==', form.name).get()).size, 1);
  });

  test('refused: they see why and can send it again; a taken domain changes nothing', async () => {
    await account();
    await store.requestCollege(asker, { ...form, emailDomain: 'cst.edu.bt' });
    await assert.rejects(store.approveRequest(asker.uid, actor), { code: 'DOMAIN_TAKEN' });
    assert.deepEqual((await auth.getUser('ask-1')).customClaims, { role: 'student', collegeId: null });
    await store.rejectRequest(asker.uid, 'That domain is another college.', actor);
    assert.equal((await request()).reason, 'That domain is another college.');
    await store.requestCollege(asker, form);
    assert.deepEqual([(await request()).status, (await request()).reason], ['pending', undefined]);
  });

  test('someone who became a lecturer meanwhile is not turned into an admin', async () => {
    await account({ role: 'lecturer', collegeId: 'cst' });
    await store.requestCollege(asker, form);
    await assert.rejects(store.approveRequest(asker.uid, actor), { code: 'HAS_OTHER_ROLE' });
  });
});

describe('users', () => {
  beforeEach(setUp);

  test('appoint a collegeAdmin and suspend a user; a superAdmin is locked', async () => {
    await auth.createUser({ uid: 'u-1', email: 'head@cst.edu.bt' });
    await store.appointCollegeAdmin('cst', { email: 'head@cst.edu.bt', reason: 'Head of IT' }, actor);
    assert.deepEqual((await auth.getUser('u-1')).customClaims, { role: 'collegeAdmin', collegeId: 'cst' });
    assert.ok((await db.doc('colleges/cst').get()).get('adminUids').includes('u-1'));

    await store.setSuspended('u-1', { suspended: true, reason: 'Left' }, actor);
    assert.equal((await auth.getUser('u-1')).disabled, true);
    await store.setSuspended('u-1', { suspended: false, reason: 'Back' }, actor);
    assert.equal((await auth.getUser('u-1')).disabled, false);

    await auth.createUser({ uid: 'sa-2', email: 'sa2@x.test' });
    await auth.setCustomUserClaims('sa-2', { role: 'superAdmin', collegeId: null });
    await assert.rejects(store.setSuspended('sa-2', { suspended: true, reason: 'x' }, actor), { code: 'SUPERADMIN_LOCKED' });
    await assert.rejects(store.appointCollegeAdmin('cst', { email: 'sa2@x.test', reason: 'x' }, actor), { code: 'SUPERADMIN_LOCKED' });
    assert.deepEqual(await auditActions(), ['collegeAdmin appointed', 'Account suspended', 'Account reactivated']);
  });

  test('a second college cannot reuse a domain', async () => {
    await assert.rejects(store.createCollege({ name: 'Copy', emailDomain: 'cst.edu.bt' }, actor), { code: 'DOMAIN_TAKEN' });
    const { id } = await store.createCollege({ name: 'Sherubtse College', emailDomain: 'sherubtse.edu.bt' }, actor);
    assert.ok(id);
    // The domain is held for this college.
    const lookup = await db.collection('collegeDomains').doc('sherubtse.edu.bt').get();
    assert.deepEqual(lookup.data(), { collegeId: id, name: 'Sherubtse College' });
  });

  test('two admins adding the same domain at once make one college', async () => {
    const add = (name) => store.createCollege({ name, emailDomain: 'race.edu.bt' }, actor);
    const results = await Promise.allSettled([add('One'), add('Two')]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'DOMAIN_TAKEN');
    assert.equal((await db.collection('colleges').where('emailDomain', '==', 'race.edu.bt').get()).size, 1);
  });

  test('settings save and record which fields changed', async () => {
    const settings = { accountName: 'Peerlytics', accountNumber: '200123456', bank: 'Bank of Bhutan', verificationMessage: 'Within 1 working day', graceDays: 7, refundPolicy: 'Within 7 days.' };
    const first = await store.saveSettings(settings, actor);
    assert.equal(first.changed.length, 6); // checkPrice is added by the request schema
    const second = await store.saveSettings({ ...settings, graceDays: 3, reason: 'Shorter grace' }, actor);
    assert.deepEqual(second.changed, ['graceDays']);
    // PEER-36: who changed them last, by name, for the settings screen.
    const saved = (await db.doc('paymentSettings/current').get()).data();
    assert.equal(saved.updatedBy, actor.uid);
    assert.equal(saved.updatedByName, actor.name || actor.email || '');
    // A changed list of apps counts as a change even though arrays never compare equal.
    const third = await store.saveSettings({ ...settings, graceDays: 3, paymentApps: ['mBoB (Bank of Bhutan)'] }, actor);
    assert.deepEqual(third.changed, ['paymentApps']);
    const fourth = await store.saveSettings({ ...settings, graceDays: 3, paymentApps: ['mBoB (Bank of Bhutan)'] }, actor);
    assert.deepEqual(fourth.changed, []);
  });

  test('a payment must name an app from Payment settings (PEER-36)', async () => {
    // Without saved settings the default list applies.
    await assert.rejects(pendingPayment({ method: 'Cash' }), { code: 'METHOD_NOT_ACCEPTED' });
    await db.doc('paymentSettings/current').set({ paymentApps: ['ePay (BoB)'] });
    await assert.rejects(pendingPayment(), { code: 'METHOD_NOT_ACCEPTED' }); // mBoB is no longer listed
    assert.ok(await pendingPayment({ method: 'ePay (BoB)' }));
  });
});

describe('one AI check of one document without a plan', () => {
  const pema = { uid: 'stu-1', name: 'Pema', email: 'pema@x.test' };
  const body = (extra = {}) => ({ fileId: 'f1', reference: 'PL-7KQD', journalNo: 'JN55500011', amount: 100, method: 'mBoB (Bank of Bhutan)', paidOn: '2026-11-15', ...extra });
  const group = async () => (await db.doc('groups/free').get()).data();
  const check = async (fileId = 'f1') => (await group()).paidChecks?.[fileId];

  beforeEach(async () => {
    await setUp();
    process.env.FLAG_AI_CHECKS_AVAILABLE = 'true';
    await db.doc('paymentSettings/current').set({ bank: 'Bank of Bhutan', accountName: 'Peerlytics', accountNumber: '200123456', refundPolicy: 'Within 7 days.' });
    await db.doc('groups/free').set({ name: 'Our essay', memberIds: ['stu-1', 'stu-2'], lecturerIds: [], collegeId: null });
    await db.doc('groups/free/files/f1').set({ name: 'Essay' });
    await db.doc('groups/free/files/f2').set({ name: 'Notes' });
  });

  test('buy, approve: only that document gets one check, and no subscription is made', async () => {
    const before = await store.checkInfo(pema, 'free', 'f1');
    assert.deepEqual([before.available, before.covered, before.price, before.status, before.fileName, before.account.number], [true, false, 100, 'none', 'Essay', '200123456']);
    assert.match(before.approvalTime, /30 minutes to 1 hour/);

    const { id } = await store.buyCheck(pema, 'free', body());
    assert.equal((await check()).status, 'pending');
    assert.equal((await group()).openChecks, 1);
    const payment = (await db.doc(`payments/${id}`).get()).data();
    assert.deepEqual([payment.kind, payment.fileId, payment.fileName, payment.collegeId], ['check', 'f1', 'Essay', '']);
    await assert.rejects(store.buyCheck({ uid: 'stu-2' }, 'free', body({ journalNo: 'JN55500012' })), { code: 'PAYMENT_PENDING' });

    await store.approvePayment(id, actor);
    assert.equal((await check()).status, 'ready');
    assert.equal(await check('f2'), undefined, 'the other document is not checked');
    assert.equal((await store.checkInfo(pema, 'free', 'f2')).status, 'none');
    assert.equal((await db.collection('subscriptions').get()).size, 0);
    await assert.rejects(store.buyCheck(pema, 'free', body({ journalNo: 'JN55500013' })), { code: 'CHECK_EXISTS' });
    // Another document can have its own.
    await store.buyCheck(pema, 'free', body({ fileId: 'f2', journalNo: 'JN55500015' }));
    assert.equal((await group()).openChecks, 2);
    assert.deepEqual(await auditActions(), ['Payment sent for checking', 'Payment approved', 'Payment sent for checking']);
    assert.equal((await db.collection('users/stu-1/notifications').get()).size, 1);
  });

  test('a rejected payment shows why, and another can be sent with a new journal number', async () => {
    const { id } = await store.buyCheck(pema, 'free', body());
    await store.rejectPayment(id, 'Journal number not found.', actor);
    const info = await store.checkInfo(pema, 'free', 'f1');
    assert.deepEqual([info.status, info.reason], ['rejected', 'Journal number not found.']);
    assert.equal((await group()).openChecks, 0);
    await assert.rejects(store.buyCheck(pema, 'free', body()), { code: 'DUPLICATE_JOURNAL' });
    await store.buyCheck(pema, 'free', body({ journalNo: 'JN55500014' }));
  });

  test('two members paying at once, or one journal number for two documents, make one payment', async () => {
    const results = await Promise.allSettled([store.buyCheck(pema, 'free', body()), store.buyCheck(pema, 'free', body({ fileId: 'f2' }))]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal((await db.collection('payments').get()).size, 1);
  });

  test('refused: outsiders, a missing document, a wrong amount, no bank details, a running plan, and while the AI is off', async () => {
    await assert.rejects(store.buyCheck({ uid: 'other' }, 'free', body()), { code: 'GROUP_NOT_FOUND' });
    await assert.rejects(store.checkInfo({ uid: 'other' }, 'free', 'f1'), { code: 'GROUP_NOT_FOUND' });
    await assert.rejects(store.buyCheck(pema, 'free', body({ fileId: 'nope' })), { code: 'ITEM_NOT_FOUND' });
    await assert.rejects(store.checkInfo(pema, 'free', 'nope'), { code: 'ITEM_NOT_FOUND' });
    await assert.rejects(store.buyCheck(pema, 'free', body({ amount: 1 })), { code: 'AMOUNT_MISMATCH' });
    await assert.rejects(store.buyCheck(pema, 'free', body({ method: 'Cash' })), { code: 'METHOD_NOT_ACCEPTED' }); // PEER-36
    await db.doc('paymentSettings/current').update({ checkPrice: 150 });
    await assert.rejects(store.buyCheck(pema, 'free', body()), { code: 'AMOUNT_MISMATCH' });

    await db.doc('subscriptions/cst').set({ status: 'active', startsAt: new Date(NOW - DAY_MS), endsAt: new Date(NOW + DAY_MS), students: 5, aiPerMonth: 1 });
    await db.doc('groups/free').update({ collegeId: 'cst' });
    await assert.rejects(store.buyCheck(pema, 'free', body({ amount: 150 })), { code: 'PLAN_COVERS' });
    await db.doc('groups/free').update({ collegeId: null });

    process.env.FLAG_AI_CHECKS_AVAILABLE = 'false';
    await assert.rejects(store.buyCheck(pema, 'free', body({ amount: 150 })), { code: 'AI_OFF' });
    assert.equal((await store.checkInfo(pema, 'free', 'f1')).available, false);
    process.env.FLAG_AI_CHECKS_AVAILABLE = 'true';
    await db.doc('paymentSettings/current').delete();
    await assert.rejects(store.buyCheck(pema, 'free', body()), { code: 'PAYMENTS_OFF' });
    assert.equal((await db.collection('payments').get()).size, 0);
  });

  test('a deleted workspace or document: the payment cannot be approved, only rejected', async () => {
    const { id } = await store.buyCheck(pema, 'free', body());
    await db.doc('groups/free/files/f1').delete();
    await assert.rejects(store.approvePayment(id, actor), { code: 'WORKSPACE_GONE' });
    await db.doc('groups/free').delete();
    await assert.rejects(store.approvePayment(id, actor), { code: 'WORKSPACE_GONE' });
    assert.equal((await store.rejectPayment(id, 'Workspace deleted, money returned.', actor)).status, 'rejected');
  });
});

describe('accounts (PEER-35)', () => {
  beforeEach(setUp);
  const collegeAdmin = { uid: 'ca-1', email: 'ca@cst.edu.bt', name: 'College Admin', role: 'collegeAdmin', collegeId: 'cst' };
  const superAdmin = { ...actor, role: 'superAdmin', collegeId: null };

  async function account(uid, role, collegeId = null, email = `${uid}@cst.edu.bt`) {
    await auth.createUser({ uid, email, displayName: uid });
    await auth.setCustomUserClaims(uid, { role, collegeId });
    await db.doc(`users/${uid}`).set({ name: uid, email, role, collegeId });
  }

  test('a college admin edits and deletes their own lecturers, and nobody else', async () => {
    await account('lec-1', 'lecturer', 'cst');
    await account('lec-other', 'lecturer', 'gcit');
    await account('stu-1', 'student');
    await db.doc('colleges/cst/seats/lec-1').set({ uid: 'lec-1', name: 'lec-1' });

    await store.editAccount('lec-1', { name: 'Karma Wangdi' }, collegeAdmin);
    assert.equal((await db.doc('users/lec-1').get()).get('name'), 'Karma Wangdi');
    assert.equal((await db.doc('colleges/cst/seats/lec-1').get()).get('name'), 'Karma Wangdi');
    assert.equal((await auth.getUser('lec-1')).displayName, 'Karma Wangdi');

    for (const uid of ['lec-other', 'stu-1', 'nobody']) {
      await assert.rejects(store.deleteAccount(uid, { reason: 'Not mine' }, collegeAdmin), { code: uid === 'nobody' ? 'USER_NOT_FOUND' : 'LECTURER_NOT_FOUND' });
    }
    await assert.rejects(store.editAccount('ca-1', { name: 'Me' }, collegeAdmin), { code: 'CANNOT_CHANGE_SELF' });
  });

  test('deleting a lecturer frees the seat and the invite, and leaves workspaces without them', async () => {
    await account('lec-1', 'lecturer', 'cst');
    await db.doc('colleges/cst/seats/lec-1').set({ uid: 'lec-1' });
    await db.doc('lecturerInvites/lec-1@cst.edu.bt').set({ collegeId: 'cst' });
    await db.doc('groups/g1').set({ name: 'Team', memberIds: ['stu-1'], lecturerIds: ['lec-1', 'lec-2'], submittedToLecturers: ['lec-1'] });
    await db.doc('reports/r1').set({ groupId: 'g1', userId: 'stu-1' });

    assert.deepEqual(await store.deleteAccount('lec-1', { reason: 'Left the college' }, collegeAdmin), { uid: 'lec-1', deleted: true });
    await assert.rejects(auth.getUser('lec-1'), { code: 'auth/user-not-found' });
    assert.equal((await db.doc('users/lec-1').get()).exists, false);
    assert.equal((await db.doc('colleges/cst/seats/lec-1').get()).exists, false);
    assert.equal((await db.doc('lecturerInvites/lec-1@cst.edu.bt').get()).exists, false);
    const g = (await db.doc('groups/g1').get()).data();
    assert.deepEqual([g.lecturerIds, g.submittedToLecturers], [['lec-2'], []]);
    assert.equal((await db.doc('reports/r1').get()).exists, true, 'handed-in work stays');
    const [entry] = (await db.collection('auditLog').get()).docs.map((d) => d.data());
    assert.deepEqual([entry.action, entry.reason, entry.actorUid, entry.details.role], ['Account deleted', 'Left the college', 'ca-1', 'lecturer']);
  });

  test('a super admin deletes any account but a super admin; assignment groups keep their students', async () => {
    await account('stu-1', 'student');
    await account('sa-2', 'superAdmin');
    await db.doc('groups/own').set({ name: 'Own', memberIds: ['stu-1', 'stu-2'], lecturerIds: [] });
    await db.doc('groups/course').set({ name: 'Group 1', assignmentId: 'as1', memberIds: ['stu-1'], lecturerIds: [] });

    await assert.rejects(store.deleteAccount('sa-2', { reason: 'No' }, superAdmin), { code: 'SUPERADMIN_LOCKED' });
    await assert.rejects(store.deleteAccount('super-1', { reason: 'No' }, superAdmin), { code: 'CANNOT_CHANGE_SELF' });
    await store.deleteAccount('stu-1', { reason: 'Duplicate account' }, superAdmin);
    assert.deepEqual((await db.doc('groups/own').get()).get('memberIds'), ['stu-2']);
    assert.deepEqual((await db.doc('groups/course').get()).get('memberIds'), ['stu-1']);
    assert.deepEqual(await auditActions(), ['Account deleted']);
  });
});

describe('college admin views (PEER-36)', () => {
  beforeEach(setUp);

  test('activity: only entries about this college, newest first', async () => {
    const { id: other } = await store.createCollege({ name: 'Gedu College', type: 'college' }, actor);
    await store.invite('cst', 'one@cst.edu.bt', actor);
    await store.invite(other, 'two@gedu.edu.bt', actor);
    await store.withdrawInvite('cst', 'one@cst.edu.bt', actor);
    const { entries } = await store.activity('cst');
    assert.deepEqual(entries.map((e) => e.action), ['Invitation withdrawn', 'Lecturer invited']);
    assert.ok(entries.every((e) => e.target.includes('one@cst.edu.bt')));
    // Every entry records the colleges it is about; an entry about no college has none.
    const log = (await db.collection('auditLog').get()).docs.map((d) => d.data());
    assert.ok(log.every((e) => Array.isArray(e.collegeIds)));
    assert.deepEqual(log.find((e) => e.action === 'College added').collegeIds, [other]);
    await assert.rejects(store.activity('nope'), { code: 'COLLEGE_NOT_FOUND' });
  });

  test('activity: only the days asked for, both ends included (PEER-51)', async () => {
    const entry = (id, at, collegeId = 'cst') => db.doc(`auditLog/${id}`).set({ at: new Date(at), action: id, collegeIds: [collegeId] });
    await Promise.all([
      entry('before', '2026-11-01T23:59:59Z'),
      entry('first', '2026-11-02T00:00:00Z'),
      entry('last', '2026-11-04T23:59:59Z'),
      entry('after', '2026-11-05T00:00:00Z'),
      entry('other', '2026-11-03T10:00:00Z', 'gcit'),
    ]);
    const days = async (range) => (await store.activity('cst', range)).entries.map((e) => e.action);
    assert.deepEqual(await days({ from: '2026-11-02', to: '2026-11-04' }), ['last', 'first']);
    assert.deepEqual(await days({ from: '2026-11-05' }), ['after']);
    assert.deepEqual(await days({ to: '2026-11-01' }), ['before']);
  });

  test('classes: this college only, with lecturers, student counts and modules', async () => {
    await db.doc('classes/c1').set({ name: '4IT', collegeId: 'cst', lecturers: [{ uid: 'le-1', name: 'Karma' }], lecturerIds: ['le-1'], studentCount: 31 });
    await db.doc('classes/c2').set({ name: '1EE', collegeId: 'cst', lecturers: [], lecturerIds: [], studentCount: 4 });
    await db.doc('classes/x1').set({ name: 'Other', collegeId: 'gcit', lecturers: [], lecturerIds: [], studentCount: 99 });
    await db.doc('courses/m1').set({ classId: 'c1', code: 'CTE308', title: 'Software Testing', lecturerName: 'Karma' });
    await db.doc('courses/m2').set({ classId: 'x1', code: 'X', title: 'Not ours' });
    const out = await store.classes('cst');
    assert.equal(out.students, 35);
    assert.deepEqual(out.classes.map((c) => [c.name, c.students, c.lecturers, c.modules.map((m) => m.code)]), [
      ['1EE', 4, [], []],
      ['4IT', 31, ['Karma'], ['CTE308']],
    ]);
  });

  test('an open invitation can be emailed again; another college cannot', async () => {
    await store.invite('cst', 'new@cst.edu.bt', actor);
    mails = [];
    assert.deepEqual(await store.resendInvite('cst', 'new@cst.edu.bt', actor), { email: 'new@cst.edu.bt', emailed: true });
    assert.deepEqual(mails.map((m) => m.to), ['new@cst.edu.bt']);
    const { invites } = await store.lecturers('cst');
    assert.ok(invites[0].emailedAt > 0);
    assert.deepEqual((await store.activity('cst')).entries.map((e) => e.action)[0], 'Invitation sent again');
    await assert.rejects(store.resendInvite('gcit', 'new@cst.edu.bt', actor), { code: 'COLLEGE_NOT_FOUND' });
    await db.doc('colleges/gcit').set({ name: 'GCIT' });
    await assert.rejects(store.resendInvite('gcit', 'new@cst.edu.bt', actor), { code: 'NOT_FOUND' });
    // Without email set up nothing is sent, and the admin is told so.
    const noMail = createBillingStore({ db, auth, now: () => NOW });
    await assert.rejects(noMail.resendInvite('cst', 'new@cst.edu.bt', actor), { code: 'EMAIL_OFF' });
  });
});

describe('editing and removing an institution (PEER-36)', () => {
  beforeEach(setUp);

  test('edit: name, type and domain; the domain moves; names on the plan and invitations follow', async () => {
    await db.doc('collegeDomains/cst.edu.bt').set({ collegeId: 'cst', name: 'CST' });
    await db.doc('subscriptions/cst').set({ collegeName: 'College of Science and Technology', status: 'active' });
    await store.invite('cst', 'new@cst.edu.bt', actor);
    const out = await store.updateCollege('cst', { name: 'CST Phuentsholing', type: 'college', emailDomain: 'cst.rub.edu.bt', reason: 'New domain' }, actor);
    assert.deepEqual(out.changed, ['name', 'emailDomain']);
    assert.equal((await db.doc('colleges/cst').get()).get('emailDomain'), 'cst.rub.edu.bt');
    assert.equal((await db.doc('collegeDomains/cst.edu.bt').get()).exists, false);
    assert.equal((await db.doc('collegeDomains/cst.rub.edu.bt').get()).get('collegeId'), 'cst');
    assert.equal((await db.doc('subscriptions/cst').get()).get('collegeName'), 'CST Phuentsholing');
    assert.equal((await db.doc('lecturerInvites/new@cst.edu.bt').get()).get('collegeName'), 'CST Phuentsholing');
    // Nothing changed: no write and no audit entry.
    const same = await store.updateCollege('cst', { name: 'CST Phuentsholing', type: 'college', emailDomain: 'cst.rub.edu.bt' }, actor);
    assert.deepEqual(same.changed, []);
    const edits = (await db.collection('auditLog').where('action', '==', 'Institution edited').get()).docs;
    assert.equal(edits.length, 1);
    assert.deepEqual(edits[0].get('collegeIds'), ['cst']);
  });

  test('edit: a domain another institution holds is refused; a missing institution is 404', async () => {
    const { id } = await store.createCollege({ name: 'Gedu College', type: 'college', emailDomain: 'gcbs.edu.bt' }, actor);
    await assert.rejects(store.updateCollege('cst', { name: 'CST', type: 'college', emailDomain: 'gcbs.edu.bt' }, actor), { code: 'DOMAIN_TAKEN' });
    await assert.rejects(store.updateCollege('nope', { name: 'X', type: 'school', emailDomain: '' }, actor), { code: 'COLLEGE_NOT_FOUND' });
    assert.equal((await db.doc(`colleges/${id}`).get()).get('emailDomain'), 'gcbs.edu.bt');
  });

  test('remove: refused while anything still depends on it', async () => {
    const refuse = (code) => assert.rejects(store.removeCollege('cst', { reason: 'Closed' }, actor), { code });
    await db.doc('subscriptions/cst').set({ status: 'active', startsAt: new Date(NOW - DAY_MS), endsAt: new Date(NOW + DAY_MS) });
    await refuse('PLAN_RUNNING');
    await db.doc('subscriptions/cst').update({ status: 'revoked' });
    await db.doc('payments/p1').set({ collegeId: 'cst', status: 'pending' });
    await refuse('PAYMENT_PENDING');
    await db.doc('payments/p1').update({ status: 'rejected' });
    await db.doc('users/le-1').set({ role: 'lecturer', collegeId: 'cst' });
    await refuse('LECTURERS_REMAIN');
    await db.doc('users/le-1').update({ role: 'student', collegeId: null });
    await db.doc('classes/c1').set({ collegeId: 'cst', name: '4IT' });
    await refuse('CLASSES_REMAIN');
    await db.doc('classes/c1').delete();
    await db.doc('groups/g1').set({ collegeId: 'cst', name: 'Group' });
    await refuse('WORKSPACES_REMAIN');
    assert.equal((await db.doc('colleges/cst').get()).exists, true);
  });

  test('remove: the admin becomes a free account; seats, invitations, domain and plan go; payments stay', async () => {
    await auth.createUser({ uid: 'ca-1', email: 'ca@cst.edu.bt' });
    await auth.setCustomUserClaims('ca-1', { role: 'collegeAdmin', collegeId: 'cst' });
    await db.doc('collegeDomains/cst.edu.bt').set({ collegeId: 'cst', name: 'CST' });
    await db.doc('colleges/cst/seats/old').set({ uid: 'old' });
    await db.doc('subscriptions/cst').set({ status: 'revoked' });
    await db.doc('payments/p1').set({ collegeId: 'cst', status: 'approved', amount: 100 });
    await store.invite('cst', 'new@cst.edu.bt', actor);

    const out = await store.removeCollege('cst', { reason: 'Closed down' }, actor);
    assert.deepEqual(out, { id: 'cst', removed: true, adminsMadeStudents: 1 });
    assert.equal((await db.doc('colleges/cst').get()).exists, false);
    assert.equal((await db.doc('colleges/cst/seats/old').get()).exists, false);
    assert.equal((await db.doc('collegeDomains/cst.edu.bt').get()).exists, false);
    assert.equal((await db.doc('lecturerInvites/new@cst.edu.bt').get()).exists, false);
    assert.equal((await db.doc('subscriptions/cst').get()).exists, false);
    assert.equal((await db.doc('payments/p1').get()).exists, true);
    assert.deepEqual((await auth.getUser('ca-1')).customClaims, { role: 'student', collegeId: null });
    assert.equal((await db.doc('users/ca-1').get()).get('role'), 'student');
    const entry = (await db.collection('auditLog').where('action', '==', 'Institution removed').get()).docs[0];
    assert.equal(entry.get('reason'), 'Closed down');
    assert.deepEqual(entry.get('collegeIds'), ['cst']);
    await assert.rejects(store.removeCollege('cst', { reason: 'Again' }, actor), { code: 'COLLEGE_NOT_FOUND' });
  });
});

describe('handing over a lecturer’s classes and modules (PEER-41)', () => {
  beforeEach(setUp);
  const collegeAdmin = { uid: 'ca-1', email: 'ca@cst.edu.bt', name: 'College Admin', role: 'collegeAdmin', collegeId: 'cst' };
  const superAdmin = { ...actor, role: 'superAdmin', collegeId: null };

  async function account(uid, role, collegeId = null, extra = {}) {
    const email = `${uid}@cst.edu.bt`;
    await auth.createUser({ uid, email, displayName: uid });
    await auth.setCustomUserClaims(uid, { role, collegeId });
    await db.doc(`users/${uid}`).set({ name: uid, email, role, collegeId, ...extra });
  }

  /** lec-1 made class 4IT and module CTE308 in it, with one assignment group handed in to them. */
  async function teaching() {
    await account('lec-1', 'lecturer', 'cst');
    await account('lec-2', 'lecturer', 'cst');
    await db.doc('classes/c1').set({ name: '4IT', collegeId: 'cst', ownerId: 'lec-1', lecturerIds: ['lec-1'], lecturers: [{ uid: 'lec-1', name: 'lec-1' }], studentCount: 1 });
    await db.doc('classes/c1/members/lec-1').set({ name: 'lec-1', role: 'lecturer' });
    await db.doc('courses/m1').set({ classId: 'c1', className: '4IT', code: 'CTE308', title: 'Testing', ownerId: 'lec-1', lecturerIds: ['lec-1'], lecturerName: 'lec-1' });
    await db.doc('groups/g1').set({ name: 'Group 1', collegeId: 'cst', courseId: 'm1', assignmentId: 'a1', memberIds: ['stu-1'], lecturerIds: ['lec-1'], submittedToLecturers: ['lec-1'] });
  }

  async function heldBy(uid) {
    const [c, m, g, member, old] = await Promise.all(['classes/c1', 'courses/m1', 'groups/g1', `classes/c1/members/${uid}`, 'classes/c1/members/lec-1'].map((p) => db.doc(p).get()));
    return {
      class: [c.get('ownerId'), c.get('lecturerIds'), c.get('lecturers').map((l) => l.uid)],
      module: [m.get('ownerId'), m.get('lecturerIds'), m.get('lecturerName')],
      group: [g.get('lecturerIds'), g.get('submittedToLecturers')],
      member: member.exists ? member.get('role') : null,
      oldMember: old.exists,
    };
  }

  test('deleting a lecturer who owns classes needs someone to take over', async () => {
    await teaching();
    assert.equal((await store.lecturers('cst')).lecturers.find((l) => l.uid === 'lec-1').mustHandOver, true);
    assert.equal((await store.lecturers('cst')).lecturers.find((l) => l.uid === 'lec-2').mustHandOver, false);
    await assert.rejects(store.deleteAccount('lec-1', { reason: 'Left' }, collegeAdmin), { code: 'HAND_OVER_REQUIRED' });
    assert.equal((await db.doc('users/lec-1').get()).exists, true, 'nothing changed');
    for (const bad of ['lec-1', 'ca-1', 'nobody']) {
      await assert.rejects(store.deleteAccount('lec-1', { reason: 'Left', successorId: bad }, collegeAdmin), { code: 'SUCCESSOR_INVALID' });
    }
    await account('lec-x', 'lecturer', 'gcit');
    await assert.rejects(store.deleteAccount('lec-1', { reason: 'Left', successorId: 'lec-x' }, collegeAdmin), { code: 'SUCCESSOR_INVALID' });
  });

  test('deleting with a successor: they own the class and module, teach the group and see what was handed in', async () => {
    await teaching();
    await store.deleteAccount('lec-1', { reason: 'Left', successorId: 'lec-2' }, collegeAdmin);
    assert.deepEqual(await heldBy('lec-2'), {
      class: ['lec-2', ['lec-2'], ['lec-2']],
      module: ['lec-2', ['lec-2'], 'lec-2'],
      group: [['lec-2'], ['lec-2']],
      member: 'lecturer',
      oldMember: false,
    });
    const [entry] = (await db.collection('auditLog').get()).docs.map((d) => d.data());
    assert.deepEqual([entry.action, entry.details.handedTo, entry.details.classes, entry.details.modules, entry.details.groups], ['Account deleted', 'lec-2', 1, 1, 1]);
  });

  test('a lecturer who only joined someone else’s class leaves without a hand-over', async () => {
    await teaching();
    await account('lec-3', 'lecturer', 'cst');
    await db.doc('classes/c1').update({ lecturerIds: ['lec-1', 'lec-3'], lecturers: [{ uid: 'lec-1', name: 'lec-1' }, { uid: 'lec-3', name: 'lec-3' }] });
    await store.deleteAccount('lec-3', { reason: 'Left' }, collegeAdmin);
    const c = (await db.doc('classes/c1').get()).data();
    assert.deepEqual([c.ownerId, c.lecturerIds], ['lec-1', ['lec-1']]);
  });

  test('a super admin deletes a lecturer with a successor from the same college', async () => {
    await teaching();
    await assert.rejects(store.deleteAccount('lec-1', { reason: 'Left' }, superAdmin), { code: 'HAND_OVER_REQUIRED' });
    await store.deleteAccount('lec-1', { reason: 'Left', successorId: 'lec-2' }, superAdmin);
    assert.equal((await heldBy('lec-2')).module[0], 'lec-2');
  });

  test('removing a lecturer hands over too, before they become a free account', async () => {
    await teaching();
    await assert.rejects(store.removeLecturer('cst', 'lec-1', collegeAdmin), { code: 'HAND_OVER_REQUIRED' });
    assert.equal((await auth.getUser('lec-1')).customClaims.role, 'lecturer', 'still a lecturer after the refusal');
    await store.removeLecturer('cst', 'lec-1', collegeAdmin, { successorId: 'lec-2' });
    assert.equal((await auth.getUser('lec-1')).customClaims.role, 'student');
    assert.equal((await heldBy('lec-2')).class[0], 'lec-2');
  });

  test('classes and modules left by someone deleted earlier are listed and can be handed over', async () => {
    await teaching();
    // Before PEER-41: the account went, its classes and modules stayed with its uid.
    await db.doc('users/lec-1').delete();
    await auth.deleteUser('lec-1');
    const before = await store.classes('cst');
    assert.deepEqual(before.formerLecturers, [{ uid: 'lec-1', name: 'lec-1', classes: ['4IT'], modules: ['CTE308 Testing'] }]);
    assert.equal(before.classes[0].orphaned, true);
    assert.equal(before.classes[0].modules[0].orphaned, true);

    await assert.rejects(store.handOverFormer('cst', 'lec-2', { successorId: 'lec-2', reason: 'Fix' }, collegeAdmin), { code: 'STILL_A_LECTURER' });
    await assert.rejects(store.handOverFormer('cst', 'nobody', { successorId: 'lec-2', reason: 'Fix' }, collegeAdmin), { code: 'NOTHING_TO_HAND_OVER' });
    await assert.rejects(store.handOverFormer('cst', 'lec-1', { successorId: 'ca-1', reason: 'Fix' }, collegeAdmin), { code: 'SUCCESSOR_INVALID' });

    assert.deepEqual(await store.handOverFormer('cst', 'lec-1', { successorId: 'lec-2', reason: 'Lecturer left' }, collegeAdmin), { uid: 'lec-1', handedTo: 'lec-2', classes: 1, modules: 1, groups: 1 });
    assert.equal((await heldBy('lec-2')).module[0], 'lec-2');
    const after = await store.classes('cst');
    assert.deepEqual([after.formerLecturers, after.classes[0].orphaned], [[], false]);
    assert.ok((await auditActions()).includes('Teaching handed over'));
  });

  test('another college’s classes are never handed over', async () => {
    await teaching();
    await db.doc('classes/c1').update({ collegeId: 'gcit' });
    await db.doc('groups/g1').update({ collegeId: 'gcit' });
    await db.doc('users/lec-1').delete();
    await assert.rejects(store.handOverFormer('cst', 'lec-1', { successorId: 'lec-2', reason: 'Fix' }, collegeAdmin), { code: 'NOTHING_TO_HAND_OVER' });
  });
});

describe('deleting your own account (PEER-42)', () => {
  beforeEach(setUp);

  async function account(uid, role, collegeId = null) {
    await auth.createUser({ uid, email: `${uid}@cst.edu.bt`, displayName: uid });
    await auth.setCustomUserClaims(uid, { role, collegeId });
    await db.doc(`users/${uid}`).set({ name: uid, email: `${uid}@cst.edu.bt`, role, collegeId });
  }
  const me = (uid, role, collegeId = null) => ({ uid, email: `${uid}@cst.edu.bt`, role, collegeId });

  test('a student leaves their class and workspaces, and their profile, inbox and sign-in go', async () => {
    await account('stu-1', 'student');
    await db.doc('classes/c1').set({ name: '4IT', collegeId: 'cst', ownerId: 'lec-1', lecturerIds: ['lec-1'], lecturers: [], studentCount: 2 });
    await db.doc('classes/c1/members/stu-1').set({ name: 'stu-1', role: 'student' });
    await db.doc('studentClasses/stu-1').set({ classId: 'c1' });
    await db.doc('groups/own').set({ name: 'Own', memberIds: ['stu-1', 'stu-2'], lecturerIds: [] });
    await db.doc('groups/course').set({ name: 'Group 1', assignmentId: 'a1', memberIds: ['stu-1'], lecturerIds: ['lec-1'] });
    await db.doc('users/stu-1/notifications/n1').set({ message: 'hi' });
    await db.doc('users/stu-1/fcmTokens/tok').set({ token: 'tok' });
    await db.doc('feedback/mine').set({ uid: 'stu-1', message: 'x' });
    await db.doc('feedback/theirs').set({ uid: 'stu-2', message: 'y' });

    assert.deepEqual(await store.deleteOwnAccount(me('stu-1', 'student')), { uid: 'stu-1', deleted: true });
    await assert.rejects(auth.getUser('stu-1'), { code: 'auth/user-not-found' });
    const [profile, place, member, klass, note] = await Promise.all(['users/stu-1', 'studentClasses/stu-1', 'classes/c1/members/stu-1', 'classes/c1', 'users/stu-1/notifications/n1'].map((p) => db.doc(p).get()));
    assert.deepEqual([profile.exists, place.exists, member.exists, klass.get('studentCount'), note.exists], [false, false, false, 1, false]);
    assert.equal((await db.doc('users/stu-1/fcmTokens/tok').get()).exists, false, 'PEER-43: push tokens go too');
    assert.deepEqual([(await db.doc('feedback/mine').get()).exists, (await db.doc('feedback/theirs').get()).exists], [false, true], 'PEER-54: their feedback goes too');
    assert.deepEqual((await db.doc('groups/own').get()).get('memberIds'), ['stu-2']);
    assert.deepEqual((await db.doc('groups/course').get()).get('memberIds'), ['stu-1'], 'handed-in group work keeps its members');
    const [entry] = (await db.collection('auditLog').get()).docs.map((d) => d.data());
    assert.deepEqual([entry.action, entry.actorUid, entry.reason], ['Account deleted', 'stu-1', 'Deleted their own account']);
  });

  test('an admin deleting a student also takes them out of their class (it used to stay counted)', async () => {
    await account('stu-2', 'student');
    await db.doc('classes/c1').set({ name: '4IT', collegeId: 'cst', lecturerIds: [], lecturers: [], studentCount: 1 });
    await db.doc('studentClasses/stu-2').set({ classId: 'c1' });
    await store.deleteAccount('stu-2', { reason: 'Duplicate' }, { ...actor, role: 'superAdmin', collegeId: null });
    assert.equal((await db.doc('classes/c1').get()).get('studentCount'), 0);
  });

  test('a lecturer who owns a class is sent to their admin; one who owns nothing can go; admins cannot', async () => {
    await account('lec-1', 'lecturer', 'cst');
    await db.doc('classes/c1').set({ name: '4IT', collegeId: 'cst', ownerId: 'lec-1', lecturerIds: ['lec-1'], lecturers: [], studentCount: 0 });
    await assert.rejects(store.deleteOwnAccount(me('lec-1', 'lecturer', 'cst')), { code: 'HAND_OVER_REQUIRED' });
    assert.equal((await db.doc('users/lec-1').get()).exists, true);
    await db.doc('classes/c1').delete();
    await store.deleteOwnAccount(me('lec-1', 'lecturer', 'cst'));
    assert.equal((await db.doc('users/lec-1').get()).exists, false);
    await assert.rejects(store.deleteOwnAccount(me('ca-1', 'collegeAdmin', 'cst')), { code: 'ADMIN_SELF_DELETE' });
  });
});

describe('pilot testing (PEER-52)', () => {
  beforeEach(setUp);
  const PILOT = { name: 'Pilot College', type: 'college', email: 'head@pilot.bt', seats: 5, students: 50, aiPerMonth: 10, days: 30 };
  const exists = async (path) => (await db.doc(path).get()).exists;
  const signedUp = async (uid) => Boolean(await auth.getUser(uid).catch(() => null));

  async function account(uid, role, collegeId = null) {
    const email = `${uid}@pilot.bt`;
    await auth.createUser({ uid, email, emailVerified: true });
    await auth.setCustomUserClaims(uid, { role, collegeId });
    await db.doc(`users/${uid}`).set({ name: uid, email, role, collegeId });
  }

  /** A pilot with an admin, a lecturer, a class with two students, a module and a started assignment. */
  async function running() {
    const { id } = await store.createPilot(PILOT, actor);
    await account('p-admin', 'collegeAdmin', id);
    await account('p-lect', 'lecturer', id);
    await account('p-stud', 'student');
    await account('p-added', 'student');
    await db.doc(`colleges/${id}/students/p-added`).set({ name: 'p-added', email: 'p-added@pilot.bt' });
    await db.doc(`colleges/${id}/seats/p-lect`).set({ uid: 'p-lect' });
    await db.doc('classes/pc').set({ name: '1IT', collegeId: id, ownerId: 'p-lect', lecturerIds: ['p-lect'], lecturers: [], studentCount: 1, joinCode: 'AAAA1111', lecturerCode: 'BBBB2222' });
    await db.doc(`classNames/c:${id}|1IT`).set({ classId: 'pc' });
    for (const code of ['AAAA1111', 'BBBB2222', 'CCCC3333']) await db.doc(`joinCodes/${code}`).set({ classId: 'pc' });
    await db.doc('classes/pc/members/p-stud').set({ name: 'p-stud', email: 'p-stud@pilot.bt', role: 'student' });
    await db.doc('studentClasses/p-stud').set({ classId: 'pc' });
    await db.doc('courses/pm').set({ classId: 'pc', ownerId: 'p-lect', lecturerIds: ['p-lect'] });
    await db.doc('courses/pm/announcements/a').set({ body: 'Hi' });
    await db.doc('assignments/pa').set({ classId: 'pc', courseId: 'pm', collegeId: id, joinCode: 'CCCC3333' });
    await db.doc('groups/pg').set({ name: 'Group 1', assignmentId: 'pa', collegeId: id, memberIds: ['p-stud'], lecturerIds: ['p-lect'] });
    await db.doc('groups/pg/files/pf').set({ name: 'Report' });
    await db.doc('documents/pf').set({ groupId: 'pg' });
    await db.doc('collabDocs/group:pg:file:pf').set({ state: 'x' });
    await db.doc('reports/pr').set({ groupId: 'pg' });
    await db.doc('submissions/ps').set({ workspaceId: 'pg' });
    await db.doc('analytics/pg/members/p-stud').set({ edits: 1 });
    await db.doc('groups/own').set({ name: 'My own', ownerId: 'p-stud', memberIds: ['p-stud'], lecturerIds: [] });
    await db.doc(`usage/${id}/months/2026-11`).set({ checks: 1 });
    await db.doc('payments/pp').set({ collegeId: id, status: 'approved', amount: 10 });
    return id;
  }
  const INSIDE = ['classes/pc', 'classes/pc/members/p-stud', 'studentClasses/p-stud', 'courses/pm', 'courses/pm/announcements/a', 'assignments/pa', 'groups/pg', 'groups/pg/files/pf',
    'documents/pf', 'collabDocs/group:pg:file:pf', 'reports/pr', 'submissions/ps', 'analytics/pg/members/p-stud', 'joinCodes/AAAA1111', 'joinCodes/BBBB2222', 'joinCodes/CCCC3333', 'payments/pp'];

  test('starting one makes the institution, its free plan and the admin’s invitation', async () => {
    const out = await store.createPilot(PILOT, actor);
    assert.equal(out.emailed, true);
    const sub = (await db.doc(`subscriptions/${out.id}`).get()).data();
    assert.deepEqual([sub.source, sub.seats, sub.students, sub.status, toMillis(sub.endsAt)], ['pilot', 5, 50, 'active', NOW + 30 * DAY_MS]);
    const invite = (await db.doc('lecturerInvites/head@pilot.bt').get()).data();
    assert.deepEqual([invite.role, invite.collegeId], ['collegeAdmin', out.id]);
    const { pilots } = await store.pilots();
    assert.deepEqual(pilots.map((p) => [p.name, p.admins.length, p.invited[0].email]), [['Pilot College', 0, 'head@pilot.bt']]);
    await assert.rejects(store.createPilot({ ...PILOT, name: 'Again' }, actor), { code: 'ALREADY_INVITED' });
    // The pilot's lecturers list shows only lecturers' invitations, and can't take back the admin's.
    assert.deepEqual((await store.lecturers(out.id)).invites, []);
    await assert.rejects(store.withdrawInvite(out.id, 'head@pilot.bt', actor), { code: 'NOT_FOUND' });
    await assert.rejects(store.invite(out.id, 'head@pilot.bt', actor), { code: 'ALREADY_INVITED' });
  });

  test('the list names its people, from the sign-in account when the profile has no name', async () => {
    await running();
    await db.doc('users/p-lect').update({ name: '', email: '' });
    const [p] = (await store.pilots()).pilots;
    assert.deepEqual(p.lecturers, [{ uid: 'p-lect', name: 'p-lect@pilot.bt', email: 'p-lect@pilot.bt' }]);
    assert.deepEqual([p.admins.length, p.students.length, p.classes, p.workspaces, p.payments], [1, 2, 1, 1, 1]);
  });

  test('its admin adds and removes students; no other institution can', async () => {
    const id = await running();
    await store.inviteStudent(id, { email: 'new@pilot.bt', classId: 'pc' }, actor);
    await assert.rejects(store.inviteStudent(id, { email: 'new@pilot.bt' }, actor), { code: 'ALREADY_INVITED' });
    await assert.rejects(store.inviteStudent(id, { email: 'p-lect@pilot.bt' }, actor), { code: 'NOT_A_STUDENT' });
    await assert.rejects(store.inviteStudent(id, { email: 'p-added@pilot.bt' }, actor), { code: 'ALREADY_STUDENT' });
    await assert.rejects(store.inviteStudent(id, { email: 'x@pilot.bt', classId: 'other' }, actor), { code: 'CLASS_NOT_FOUND' });
    await assert.rejects(store.inviteStudent('cst', { email: 'x@cst.edu.bt' }, actor), { code: 'NOT_PILOT' });
    const list = await store.students(id);
    assert.deepEqual(list.students.map((s) => [s.uid, s.className]), [['p-added', ''], ['p-stud', '1IT']]);
    assert.deepEqual(list.invites.map((i) => [i.email, i.className]), [['new@pilot.bt', '1IT']]);

    await store.removeStudent(id, 'p-stud', actor);
    assert.equal(await exists('studentClasses/p-stud'), false);
    assert.equal((await db.doc('classes/pc').get()).get('studentCount'), 0);
    assert.equal(await signedUp('p-stud'), true);
    await assert.rejects(store.removeStudent(id, 'p-stud', actor), { code: 'STUDENT_NOT_FOUND' });
  });

  test('PEER-54: a CSV list adds each student or says why not, in order', async () => {
    const id = await running();
    const out = await store.inviteStudents(id, [
      { email: 'csv1@pilot.bt', classId: 'pc' },
      { email: 'CSV1@pilot.bt' },
      { email: 'p-lect@pilot.bt' },
      { email: 'csv2@pilot.bt', classId: 'other' },
      { email: 'csv3@pilot.bt' },
    ], actor);
    assert.deepEqual(out.results.map((r) => [r.email, r.ok, r.code]), [
      ['csv1@pilot.bt', true, undefined],
      ['csv1@pilot.bt', false, 'DUPLICATE'],
      ['p-lect@pilot.bt', false, 'NOT_A_STUDENT'],
      ['csv2@pilot.bt', false, 'CLASS_NOT_FOUND'],
      ['csv3@pilot.bt', true, undefined],
    ]);
    assert.equal(out.added, 2);
    assert.deepEqual((await store.students(id)).invites.map((i) => i.email).sort(), ['csv1@pilot.bt', 'csv3@pilot.bt']);
    await assert.rejects(store.inviteStudents('cst', [{ email: 'x@cst.edu.bt' }], actor), { code: 'NOT_PILOT' });
  });

  test('removing it deletes its people and everything they made, and nothing else', async () => {
    const id = await running();
    await account('other-stud', 'student');
    await db.doc('classes/cc').set({ name: '1IT', collegeId: 'cst', lecturerIds: [], studentCount: 1 });
    await db.doc('studentClasses/other-stud').set({ classId: 'cc' });
    await db.doc('groups/pg').update({ memberIds: ['p-stud', 'other-stud'] }); // a guest from another institution
    await db.doc('groups/pg2').set({ collegeId: 'cst', memberIds: ['other-stud'] });
    await db.doc('documents/keep').set({ groupId: 'pg2' });
    await db.doc('payments/keep').set({ collegeId: 'cst', status: 'approved', amount: 10 });
    // PEER-54: feedback from its people goes with them; other feedback stays.
    await db.doc('feedback/f-pilot').set({ uid: 'p-stud', collegeId: id, message: 'x' });
    await db.doc('feedback/f-other').set({ uid: 'other-stud', collegeId: 'cst', message: 'y' });
    const out = await store.removePilot(id, { reason: 'Finished', everyone: true }, actor);
    assert.equal(await exists('feedback/f-pilot'), false);
    assert.equal(await exists('feedback/f-other'), true);
    assert.deepEqual([out.accounts, out.keptAccounts, out.classes, out.payments], [4, 1, 1, 1]);
    for (const path of [...INSIDE, 'groups/own', `colleges/${id}`, `subscriptions/${id}`, `usage/${id}/months/2026-11`, `colleges/${id}/students/p-added`, `colleges/${id}/seats/p-lect`, `classNames/c:${id}|1IT`, 'lecturerInvites/head@pilot.bt']) {
      assert.equal(await exists(path), false, path);
    }
    for (const uid of ['p-admin', 'p-lect', 'p-stud', 'p-added']) assert.deepEqual([uid, await signedUp(uid), await exists(`users/${uid}`)], [uid, false, false]);
    assert.equal(await signedUp('other-stud'), true);
    for (const path of ['users/other-stud', 'studentClasses/other-stud', 'classes/cc', 'groups/pg2', 'documents/keep', 'payments/keep', 'colleges/cst']) assert.equal(await exists(path), true, path);
    assert.equal((await auditActions()).at(-1), 'Pilot removed');
    await assert.rejects(store.removePilot(id, { reason: 'Again' }, actor), { code: 'COLLEGE_NOT_FOUND' });
    await assert.rejects(store.removePilot('cst', { reason: 'Not one' }, actor), { code: 'NOT_PILOT' });
  });

  test('accounts older than the pilot become free ones, unless asked for', async () => {
    const id = await running();
    await db.doc(`colleges/${id}`).update({ pilotStartedAt: new Date(Date.now() + DAY_MS) }); // everyone is older
    const out = await store.removePilot(id, { reason: 'Finished' }, actor);
    assert.deepEqual([out.accounts, out.keptAccounts], [0, 4]);
    for (const uid of ['p-admin', 'p-lect', 'p-stud', 'p-added']) {
      assert.deepEqual((await auth.getUser(uid)).customClaims, { role: 'student', collegeId: null }, uid);
    }
    for (const path of INSIDE) assert.equal(await exists(path), false, path);
    assert.equal(await exists('groups/own'), true);
  });

  test('test payments go only when the number is still what was shown; waiting ones stay', async () => {
    for (const [id, status] of [['a', 'approved'], ['b', 'rejected'], ['c', 'pending']]) await db.doc(`payments/${id}`).set({ status, amount: 500 });
    await assert.rejects(store.clearPayments({ count: 1, reason: 'Tests' }, actor), { code: 'PAYMENTS_CHANGED' });
    assert.equal(await exists('payments/a'), true);
    assert.deepEqual(await store.clearPayments({ count: 2, reason: 'Tests' }, actor), { deleted: 2, total: 500 });
    assert.deepEqual((await db.collection('payments').get()).docs.map((d) => d.id), ['c']);
    assert.ok((await auditActions()).includes('Test payments deleted'));
  });
});

describe('payments sent at the same moment and smaller plans (PEER-72)', () => {
  beforeEach(setUp);

  const admin2 = { uid: 'ca-2', name: 'Other Admin', email: 'ca@rub.edu.bt' };
  const pay = (collegeId, payer, more = {}) =>
    store.submitPayment(collegeId, payer, { planId: 'college20', reference: 'PL-7KQD', journalNo: 'JN84111520', amount: 25000, method: 'mBoB (Bank of Bhutan)', paidOn: '2026-11-05', ...more });
  const caOne = { uid: 'ca-1', name: 'College Admin', email: 'ca@cst.edu.bt' };
  async function lecturerWithSeat(uid) {
    await db.doc(`users/${uid}`).set({ name: uid, email: `${uid}@cst.edu.bt`, role: 'lecturer', collegeId: 'cst' });
    await store.assignSeat('cst', uid, actor);
  }

  test('two payments from one college at once: one waits, the other is refused', async () => {
    const results = await Promise.allSettled([pay('cst', caOne, { journalNo: 'JN10000001' }), pay('cst', caOne, { journalNo: 'JN10000002' })]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'PAYMENT_PENDING');
    assert.equal((await db.collection('payments').where('collegeId', '==', 'cst').get()).size, 1);
  });

  test('one journal number from two colleges at once makes one payment, and its key is kept', async () => {
    await db.doc('colleges/rub').set({ name: 'Royal University', emailDomain: 'rub.edu.bt', adminUids: ['ca-2'] });
    const results = await Promise.allSettled([pay('cst', caOne), pay('rub', admin2)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'DUPLICATE_JOURNAL');
    const { id } = results.find((r) => r.status === 'fulfilled').value;
    assert.equal((await db.doc('paymentJournals/JN84111520').get()).data().paymentId, id);
  });

  test('a payment sent before PEER-72 (no key) still blocks its journal number', async () => {
    await db.doc('payments/old').set({ collegeId: 'other', journalNo: 'JN84111520', status: 'approved', amount: 1 });
    await assert.rejects(pay('cst', caOne), { code: 'DUPLICATE_JOURNAL' });
  });

  test('clearing test payments frees their journal numbers', async () => {
    const { id } = await pay('cst', caOne);
    await store.rejectPayment(id, 'Duplicate of an earlier payment.', actor);
    await store.clearPayments({ count: 1, reason: 'Tests' }, actor);
    assert.equal((await db.doc('paymentJournals/JN84111520').get()).exists, false);
    await pay('cst', caOne);
  });

  test('a plan with fewer seats than are in use is refused on paying, approving and granting', async () => {
    await db.doc('plans/small').set({ name: 'Small · 1 seat', price: 9000, days: 365, seats: 1, students: 100, aiPerMonth: 100, hidden: false });
    await store.grant({ collegeId: 'cst', planId: 'college20', days: 30, reason: 'Pilot' }, actor);
    await lecturerWithSeat('le-1');
    const { id } = await pay('cst', caOne, { planId: 'small', amount: 9000 }); // one seat in use: fits
    await lecturerWithSeat('le-2'); // a second seat before the approval
    await assert.rejects(store.approvePayment(id, actor), { code: 'TOO_MANY_SEATS' });
    assert.equal((await db.doc(`payments/${id}`).get()).data().status, 'pending'); // still waiting; reject it or free a seat
    await store.rejectPayment(id, 'Too many seats.', actor);
    await assert.rejects(pay('cst', caOne, { planId: 'small', amount: 9000, journalNo: 'JN20000001' }), { code: 'TOO_MANY_SEATS' });
    await assert.rejects(store.grant({ collegeId: 'cst', planId: 'small', days: 30, reason: 'Downgrade' }, actor), { code: 'TOO_MANY_SEATS' });
    await store.removeSeat('cst', 'le-2', actor);
    await pay('cst', caOne, { planId: 'small', amount: 9000, journalNo: 'JN20000002' });
  });
});
