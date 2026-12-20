// The billing store against the Firebase Auth and Firestore emulators. Run from the repo root:
// npm run test:billing (firebase emulators:exec sets the *_EMULATOR_HOST variables).
import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { DAY_MS, toMillis } from '../../../src/utils/billing.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { createBillingStore } from './store.js';
import { lecturerCovered, releaseStale, reserveWords, RESERVATION_MS, settleWords, takeStudentSeats } from './meter.js';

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
  await db.doc('plans/sem').set({ name: 'Semester', pricePerStudent: 250, wordsPerStudent: 3_000, extraPer1000: 60, semesterStart: null, semesterEnd: null, maxStudents: 200, archived: false });
  await db.doc('users/ca-1').set({ name: 'College Admin', email: 'ca@cst.edu.bt', role: 'collegeAdmin', collegeId: 'cst' });
}

before(() => {
  const admin = getAdmin();
  assert.ok(admin, 'Admin SDK should start against the emulator');
  ({ db, auth } = admin);
});

const SEM = { collegeId: 'cst', planId: 'sem', seats: 100, startOn: '2026-11-01', endOn: '2027-03-31' };
const NEXT = { startOn: '2027-07-01', endOn: '2027-12-15' };
const PLAN_BODY = { name: 'Semester', pricePerStudent: 250, wordsPerStudent: 3_000, extraPer1000: 60, semesterStart: null, semesterEnd: null, maxStudents: 200 };
const subOf = async (id) => (await db.doc(`subscriptions/${id}`).get()).data();
const invoiceOf = async (no) => (await db.doc(`invoices/${no}`).get()).data();
const pay = (no, amountNu, bankRef = 'JN84111520', paidOn = '2026-11-05') => store.payInvoice(no, { amountNu, paidOn, bankRef }, actor);

/** A subscription for SEM (or other dates), paid. */
async function paidSubscription(more = {}, bankRef = 'JN84111520') {
  const out = await store.createSubscription({ ...SEM, ...more }, actor);
  await pay(out.invoice, out.amountNu, bankRef);
  return out;
}

describe('plans, subscriptions and invoices (PEER-73)', () => {
  beforeEach(setUp);

  test('created, it waits with its invoice; paid, it is active with its words and the college admin is told', async () => {
    const out = await store.createSubscription(SEM, actor);
    assert.deepEqual([out.invoice, out.amountNu, out.words], ['PL-2026-0001', 25_000, 300_000]);
    const sub = await subOf(out.id);
    assert.deepEqual([sub.kind, sub.status, sub.seats, sub.wordsTotal, sub.wordsUsed, sub.plan.id, sub.plan.pricePerStudent], ['semester', 'pending', 100, 300_000, 0, 'sem', 250]);
    assert.deepEqual([toMillis(sub.startsAt), toMillis(sub.endsAt)], [Date.UTC(2026, 10, 1), Date.UTC(2027, 3, 1)]); // the last day is included
    const invoice = await invoiceOf(out.invoice);
    assert.deepEqual(
      [invoice.kind, invoice.status, invoice.totalNu, invoice.collegeName, invoice.dueOn, invoice.lines.map((l) => [l.qty, l.unitNu, l.amountNu])],
      ['subscription', 'unpaid', 25_000, 'College of Science and Technology', '2026-11-29', [[100, 250, 25_000]]]
    );
    assert.deepEqual([invoice.planId, invoice.planName], ['sem', 'Semester'], 'Reports filters invoices by plan');
    assert.equal((await db.collection('users/ca-1/notifications').get()).size, 0, 'nobody is told before it is paid');

    assert.deepEqual(await pay(out.invoice, 25_000), { status: 'paid', subscription: 'active' });
    assert.equal((await subOf(out.id)).status, 'active');
    const paid = await invoiceOf(out.invoice);
    assert.deepEqual([paid.status, paid.payment.bankRef, paid.payment.amountNu, paid.payment.recordedBy.uid], ['paid', 'JN84111520', 25_000, 'super-1']);
    assert.equal((await db.doc('paymentJournals/JN84111520').get()).get('paymentId'), out.invoice);
    assert.deepEqual(await auditActions(), ['Subscription created (waiting for payment)', 'Invoice paid']);
    const [note] = (await db.collection('users/ca-1/notifications').get()).docs.map((d) => d.data());
    assert.deepEqual([note.type, note.link], ['payment', { view: 'admin', screen: 'ca-plan' }]);
    assert.match(note.message, /PL-2026-0001.*active from 2026-11-01 to 2027-03-31/);
    // Numbers go up within the year.
    assert.equal((await store.createSubscription({ ...SEM, ...NEXT }, actor)).invoice, 'PL-2026-0002');
  });

  test('paying is refused for a wrong amount, a future date, a used bank reference, a missing invoice, or twice', async () => {
    const a = await store.createSubscription(SEM, actor);
    const b = await store.createSubscription({ ...SEM, ...NEXT }, actor);
    await assert.rejects(pay(a.invoice, 1), { code: 'AMOUNT_MISMATCH' });
    await assert.rejects(pay(a.invoice, 25_000, 'JN1', '2026-11-16'), { code: 'DATE_IN_FUTURE' });
    await assert.rejects(pay('PL-2026-0099', 25_000), { code: 'NOT_FOUND' });
    await pay(a.invoice, 25_000, 'JN1');
    await assert.rejects(pay(a.invoice, 25_000, 'JN2'), { code: 'ALREADY_REVIEWED' });
    await assert.rejects(pay(b.invoice, 25_000, 'JN1'), { code: 'DUPLICATE_JOURNAL' });
    // A journal number used by a payment from before PEER-73 is taken too.
    await db.doc('payments/old').set({ collegeId: 'other', journalNo: 'JN3', status: 'approved' });
    await assert.rejects(pay(b.invoice, 25_000, 'JN3'), { code: 'DUPLICATE_JOURNAL' });
    assert.equal((await invoiceOf(b.invoice)).status, 'unpaid');
    assert.equal((await subOf(b.id)).status, 'pending');
  });

  test('two invoices paid with one bank reference at the same moment: one is paid', async () => {
    const a = await store.createSubscription(SEM, actor);
    const b = await store.createSubscription({ ...SEM, ...NEXT }, actor);
    const results = await Promise.allSettled([pay(a.invoice, 25_000), pay(b.invoice, 25_000)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'DUPLICATE_JOURNAL');
    assert.equal((await db.collection('invoices').where('status', '==', 'paid').get()).size, 1);
  });

  test('dates that overlap a running subscription are refused; renewing for the next semester is not', async () => {
    const first = await paidSubscription();
    const overlap = await store.createSubscription({ ...SEM, startOn: '2027-03-01', endOn: '2027-06-30' }, actor);
    await assert.rejects(pay(overlap.invoice, 25_000, 'JN2'), { code: 'DATES_OVERLAP' });
    const next = await store.renewSubscription(first.id, { startOn: '2027-04-01', endOn: '2027-08-31' }, actor);
    assert.equal(next.amountNu, 25_000, 'the same seats unless others are given');
    assert.equal((await subOf(next.id)).renewsFrom, first.id);
    await pay(next.invoice, 25_000, 'JN3');
    assert.equal((await subOf(next.id)).status, 'active');
    const fewer = await store.renewSubscription(first.id, { seats: 40, ...NEXT }, actor);
    assert.equal(fewer.amountNu, 10_000);
    assert.ok((await auditActions()).includes('Subscription renewed (waiting for payment)'));
  });

  test('a top-up and more seats are invoiced, and add their words and seats only when paid', async () => {
    const { id } = await paidSubscription();
    await db.doc(`subscriptions/${id}`).update({ wordsUsed: 300_000, warned: { near: true, full: true } });
    const top = await store.topUp(id, { words: 1_500 }, actor);
    assert.equal(top.totalNu, 120); // rounded up to 2,000 words at Nu. 60 per 1,000
    assert.deepEqual([(await invoiceOf(top.invoice)).kind, (await invoiceOf(top.invoice)).words], ['topup', 2_000]);
    assert.equal((await subOf(id)).wordsTotal, 300_000);
    await pay(top.invoice, 120, 'JN2');
    let sub = await subOf(id);
    assert.equal(sub.wordsTotal, 302_000);
    assert.deepEqual(sub.warned, { near: true, full: false }, 'the 100% warning can come again');

    const more = await store.addSeats(id, { seats: 10 }, actor);
    assert.equal(more.totalNu, 2_500);
    await pay(more.invoice, 2_500, 'JN3');
    sub = await subOf(id);
    assert.deepEqual([sub.seats, sub.wordsTotal], [110, 332_000]);
    await assert.rejects(store.addSeats(id, { seats: 91 }, actor), { code: 'TOO_MANY_SEATS' }); // the plan allows 200

    await db.doc(`subscriptions/${id}`).update({ 'plan.extraPer1000': null });
    await assert.rejects(store.topUp(id, { words: 1_000 }, actor), { code: 'NO_TOPUP_PRICE' });
    assert.equal((await store.topUp(id, { words: 1_000, pricePer1000: 50 }, actor)).totalNu, 50);

    const pending = await store.createSubscription({ ...SEM, ...NEXT }, actor);
    await assert.rejects(store.topUp(pending.id, { words: 1_000 }, actor), { code: 'NOT_RUNNING' });
    await assert.rejects(store.topUp('nope', { words: 1_000 }, actor), { code: 'NOT_FOUND' });
  });

  test('suspend and resume; cancel or void one nobody paid for', async () => {
    const { id } = await paidSubscription();
    await store.suspendSubscription(id, 'Payment bounced', actor);
    assert.deepEqual([(await subOf(id)).status, (await subOf(id)).suspendedReason], ['suspended', 'Payment bounced']);
    await assert.rejects(store.suspendSubscription(id, 'Again', actor), { code: 'NOT_ACTIVE' });
    await store.resumeSubscription(id, 'Paid again', actor);
    assert.equal((await subOf(id)).status, 'active');
    await assert.rejects(store.resumeSubscription(id, 'Again', actor), { code: 'NOT_SUSPENDED' });

    const q = await store.createSubscription({ ...SEM, ...NEXT }, actor);
    await store.cancelSubscription(q.id, 'Changed their mind', actor);
    assert.deepEqual([(await subOf(q.id)).status, (await invoiceOf(q.invoice)).status], ['cancelled', 'void']);
    await assert.rejects(store.cancelSubscription(q.id, 'Again', actor), { code: 'NOT_PENDING' });
    await assert.rejects(pay(q.invoice, 25_000, 'JN9'), { code: 'ALREADY_REVIEWED' });

    const r = await store.createSubscription({ ...SEM, ...NEXT }, actor);
    await store.voidInvoice(r.invoice, 'Wrong number of students', actor);
    assert.deepEqual([(await subOf(r.id)).status, (await invoiceOf(r.invoice)).voidReason], ['cancelled', 'Wrong number of students']);
    await assert.rejects(store.voidInvoice(r.invoice, 'Again', actor), { code: 'ALREADY_REVIEWED' });
    assert.deepEqual((await auditActions()).filter((a) => !a.startsWith('Subscription created') && a !== 'Invoice paid'), [
      'Subscription suspended', 'Subscription resumed', 'Subscription cancelled', 'Invoice voided',
    ]);
  });

  test('plans: a sold subscription keeps its price; archived plans are not sold; used plans are not deleted', async () => {
    const out = await store.createSubscription(SEM, actor);
    await store.updatePlan('sem', { ...PLAN_BODY, pricePerStudent: 300 }, actor);
    assert.equal((await subOf(out.id)).plan.pricePerStudent, 250);
    await pay(out.invoice, 25_000);
    assert.equal((await store.createSubscription({ ...SEM, ...NEXT }, actor)).amountNu, 30_000);
    await assert.rejects(store.createSubscription({ ...SEM, seats: 201 }, actor), { code: 'TOO_MANY_SEATS' });
    await assert.rejects(store.deletePlan('sem', actor), { code: 'PLAN_IN_USE' });
    await store.archivePlan('sem', true, actor);
    await assert.rejects(store.createSubscription({ ...SEM, ...NEXT }, actor), { code: 'PLAN_ARCHIVED' });
    await store.archivePlan('sem', false, actor);
    await assert.rejects(store.createSubscription({ ...SEM, planId: 'nope' }, actor), { code: 'PLAN_NOT_FOUND' });
    await assert.rejects(store.createSubscription({ ...SEM, collegeId: 'nope' }, actor), { code: 'COLLEGE_NOT_FOUND' });

    const { id } = await store.createPlan({ ...PLAN_BODY, name: 'Typo plan' }, actor);
    assert.equal((await db.doc(`plans/${id}`).get()).get('archived'), false);
    await store.deletePlan(id, actor);
    await assert.rejects(store.deletePlan(id, actor), { code: 'PLAN_NOT_FOUND' });
    assert.deepEqual((await auditActions()).filter((a) => a.startsWith('Plan')), ['Plan edited', 'Plan archived', 'Plan restored', 'Plan created', 'Plan deleted']);
  });

  test('the college admin sees the running subscription, its words, a projection and unpaid invoices', async () => {
    const { id } = await paidSubscription();
    await store.createSubscription({ ...SEM, ...NEXT }, actor);
    await db.doc(`subscriptions/${id}`).update({ wordsUsed: 150_000, studentsCounted: 80 });
    const view = await store.overview('cst');
    assert.equal(view.unpaidInvoices, 1);
    const s = view.subscription;
    assert.deepEqual([s.id, s.status, s.planName, s.seats, s.studentsCounted, s.pool.used, s.pool.left], [id, 'running', 'Semester', 100, 80, 150_000, 150_000]);
    assert.equal(s.runsOut, true, 'half the words in two weeks of a five-month semester');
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

  test('removing a lecturer takes the role, and only at their own college', async () => {
    await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
    await db.doc('colleges/other').set({ name: 'Other' });
    await assert.rejects(store.removeLecturer('other', 'le-1', actor), { code: 'LECTURER_NOT_FOUND' });
    await store.removeLecturer('cst', 'le-1', actor);
    assert.deepEqual((await auth.getUser('le-1')).customClaims, { role: 'student', collegeId: null });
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

  describe('word pools (PEER-73)', () => {
    const group = { collegeId: 'cst', lecturerIds: ['le-1'], assignmentId: 'as-1', courseId: 'm1' };
    const words = (n) => 'word '.repeat(n);
    const reserve = (text, extra = {}) => reserveWords({ db, group, groupId: 'g1', text, now: NOW, ...extra });
    const pool = (data = {}) => db.doc('subscriptions/s1').set({
      kind: 'semester', collegeId: 'cst', collegeName: 'CST', plan: { id: 'sem', name: 'Semester' }, status: 'active',
      startsAt: new Date(NOW - DAY_MS), endsAt: new Date(NOW + 30 * DAY_MS), seats: 2, studentsCounted: 0,
      wordsTotal: 1_000, wordsUsed: 0, wordsReserved: 0, warned: { near: false, full: false }, ...data,
    });
    const s1 = async () => (await db.doc('subscriptions/s1').get()).data();

    test('both services are reserved for, the words sent are counted, by month, lecturer and module', async () => {
      await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
      await pool();
      const r = await reserve(words(100));
      assert.equal(r.words, 200);
      assert.deepEqual([(await s1()).wordsReserved, (await s1()).wordsUsed], [200, 0]);
      await settleWords({ db, reservation: r.reservation, used: 200, group, now: NOW });
      assert.deepEqual([(await s1()).wordsReserved, (await s1()).wordsUsed], [0, 200]);
      assert.equal((await db.doc(`subscriptions/s1/reservations/${r.reservation.id}`).get()).get('status'), 'final');
      const use = await store.usage('cst', { from: '2026-11' });
      assert.deepEqual([use.words, use.checked, use.unchecked], [200, 1, 0]);
      assert.deepEqual(use.byLecturer, [{ uid: 'le-1', name: 'le-1', words: 200 }]);
      assert.deepEqual(use.byCourse.map((c) => [c.id, c.words]), [['m1', 200]]);
      assert.deepEqual([use.subscription.id, use.subscription.pool.used, use.subscription.pool.left], ['s1', 200, 800]);
    });

    // ── PEER-74: what the services cost ──────────────────────────────────────────────────
    const PRICES = { pangramUsdPer1000Words: 0.5, openaiInputUsdPer1M: 0.25, openaiOutputUsdPer1M: 2, usdToNu: 86.5, rateOn: '2026-11-01', monthlyCapUsd: 10 };
    const records = async () => (await db.collection('aiUsage').get()).docs.map((d) => d.data());

    test('PEER-74: a settled check writes one usage record with its cost, and the month adds up', async () => {
      await pool();
      await store.saveAiPricing(PRICES, actor);
      const r = await reserve(words(100));
      const usage = { pangramWords: 100, openaiInputTokens: 4_000, openaiOutputTokens: 500 };
      await settleWords({ db, reservation: r.reservation, used: 200, group, now: NOW, usage, fileId: 'f1', groupId: 'g1' });
      const [rec] = await records();
      assert.deepEqual(
        [rec.kind, rec.month, rec.collegeId, rec.subscriptionId, rec.lecturerId, rec.courseId, rec.assignmentId, rec.fileId, rec.words, rec.detection],
        ['check', '2026-11', 'cst', 's1', 'le-1', 'm1', 'as-1', 'f1', 200, true]
      );
      // 0.1 × 0.5 = 0.05 for Pangram; 0.001 + 0.001 for OpenAI; at the rate of its day.
      assert.deepEqual([rec.pangramUsd, rec.openaiUsd, rec.usd, rec.nu, rec.usdToNu, rec.rateOn], [0.05, 0.002, 0.052, 4.5, 86.5, '2026-11-01']);
      const spend = (await db.doc('aiSpend/2026-11').get()).data();
      assert.deepEqual([spend.usd, spend.checks, spend.words, spend.pangramWords, spend.byCollege.cst.usd], [0.052, 1, 200, 100, 0.052]);
      // A later price change never changes what was recorded.
      await store.saveAiPricing({ ...PRICES, pangramUsdPer1000Words: 5 }, actor);
      assert.equal((await records())[0].pangramUsd, 0.05);
      assert.deepEqual((await auditActions()).filter((a) => a === 'AI prices saved').length, 2);
    });

    test('PEER-74: tokens billed for an answer that was not used are recorded, without counting pool words', async () => {
      await pool();
      const r = await reserve(words(100));
      await settleWords({ db, reservation: r.reservation, used: 0, group, now: NOW, usage: { openaiInputTokens: 900, openaiOutputTokens: 40 } });
      const [rec] = await records();
      assert.deepEqual([rec.words, rec.openaiInputTokens, rec.usd], [0, 900, null], 'no prices yet: no cost is guessed');
      assert.equal((await db.doc('aiSpend/2026-11').get()).get('unpriced'), 1);
      assert.equal((await s1()).wordsUsed, 0);
    });

    test('PEER-74: at the monthly cap no paid call is made; without a cap nothing stops', async () => {
      await pool();
      assert.equal((await reserve(words(10))).words, 20, 'no prices: no cap');
      await store.saveAiPricing(PRICES, actor);
      await db.doc('aiSpend/2026-11').set({ usd: 9.99 });
      assert.ok((await reserve(words(10))).words > 0, 'just under the cap');
      await db.doc('aiSpend/2026-11').set({ usd: 10 });
      assert.equal((await reserve(words(10))).reason, 'SPEND_CAP');
      assert.ok((await reserve(words(10), { now: Date.UTC(2026, 11, 1, 1) })).words > 0, 'a new month starts again');
      await store.saveAiPricing({ ...PRICES, monthlyCapUsd: null }, actor);
      assert.ok((await reserve(words(10))).words > 0);
    });

    test('PEER-74: a pool with words for one service only runs the writing analysis alone', async () => {
      await pool({ wordsUsed: 880 }); // 120 left: 100 words need 200 for both, 100 for one
      const r = await reserve(words(100));
      assert.deepEqual([r.words, r.detection], [100, false]);
      assert.equal((await reserve(words(100))).reason, 'POOL_EMPTY', '20 left is not enough for one');
      await pool();
      assert.equal((await reserve(words(100))).detection, true);
    });

    test('PEER-74: a super admin gives words back or takes them away, never below what is used', async () => {
      await pool({ wordsUsed: 900, warned: { near: true, full: false } });
      assert.deepEqual(await store.adjustWords('s1', { words: 1_000, reason: 'A check failed twice' }, actor), { wordsTotal: 2_000 });
      assert.deepEqual([(await s1()).wordsTotal, (await s1()).warned.near], [2_000, false], 'the 80% warning can come again');
      await assert.rejects(store.adjustWords('s1', { words: -1_200, reason: 'Too much' }, actor), { code: 'BELOW_USED' });
      await store.adjustWords('s1', { words: -1_100, reason: 'Given by mistake' }, actor);
      assert.equal((await s1()).wordsTotal, 900);
      await assert.rejects(store.adjustWords('nope', { words: 5, reason: 'x y z' }, actor), { code: 'NOT_FOUND' });
      const adj = (await records()).filter((r) => r.kind === 'adjustment').map((r) => [r.words, r.reason, r.byName]).sort((a, b) => a[0] - b[0]);
      assert.deepEqual(adj, [[-1_100, 'Given by mistake', 'Super One'], [1_000, 'A check failed twice', 'Super One']]);
      assert.ok((await auditActions()).includes('Words given back'));
      assert.ok((await auditActions()).includes('Words taken away'));
    });

    test('PEER-74: what Pangram and OpenAI really billed is kept beside our estimate, never for a future month', async () => {
      await db.doc('aiSpend/2026-11').set({ usd: 1.5 });
      await store.setProviderBilled('2026-11', { pangramUsd: 1.2, openaiUsd: 0.4, note: 'From the November bills' }, actor);
      const spend = (await db.doc('aiSpend/2026-11').get()).data();
      assert.deepEqual([spend.usd, spend.billed.pangramUsd, spend.billed.openaiUsd, spend.billed.byName], [1.5, 1.2, 0.4, 'Super One']);
      await assert.rejects(store.setProviderBilled('2026-12', { pangramUsd: 1, openaiUsd: 1, note: '' }, actor), { code: 'FUTURE_MONTH' });
    });

    test("PEER-74: a lecturer sees their own words this semester, by module, and the pool's fill", async () => {
      await pool();
      const mine = await reserve(words(100));
      await settleWords({ db, reservation: mine.reservation, used: 200, group, now: NOW, usage: { openaiInputTokens: 10 } });
      const theirs = await reserve(words(50), { group: { ...group, lecturerIds: ['le-2'], courseId: 'm2' } });
      await settleWords({ db, reservation: theirs.reservation, used: 100, group: { ...group, lecturerIds: ['le-2'], courseId: 'm2' }, now: NOW, usage: { openaiInputTokens: 10 } });
      const out = await store.lecturerWords({ uid: 'le-1', collegeId: 'cst' });
      assert.deepEqual([out.words, out.checks, out.byCourse], [200, 1, [{ courseId: 'm1', words: 200, checks: 1 }]]);
      assert.deepEqual([out.subscription.pool.used, out.subscription.pool.left], [300, 700]);
      assert.deepEqual(await store.lecturerWords({ uid: 'le-1', collegeId: 'other' }), { subscription: null, words: 0, checks: 0, byCourse: [] });
    });

    test('the pool stops exactly at its words, also for requests at the same moment', async () => {
      await pool();
      const all = await Promise.all(Array.from({ length: 8 }, () => reserve(words(100))));
      assert.equal(all.reduce((n, r) => n + r.words, 0), 1_000);
      assert.deepEqual([...new Set(all.filter((r) => !r.words).map((r) => r.reason))], ['POOL_EMPTY']);
      assert.equal((await s1()).wordsReserved, 1_000);
    });

    test('words come back when no service answered or a crash left them; only what was sent is counted', async () => {
      await pool();
      const none = await reserve(words(100));
      await settleWords({ db, reservation: none.reservation, used: 0, group, now: NOW });
      const half = await reserve(words(100));
      await settleWords({ db, reservation: half.reservation, used: 100, group, now: NOW });
      const lost = await reserve(words(100));
      assert.equal(await releaseStale({ db, now: NOW + RESERVATION_MS - 1 }), 0, 'not yet');
      assert.equal(await releaseStale({ db, now: NOW + RESERVATION_MS + 1 }), 1);
      await settleWords({ db, reservation: lost.reservation, used: 200, group, now: NOW }); // too late: nothing is counted
      assert.deepEqual([(await s1()).wordsUsed, (await s1()).wordsReserved], [100, 0]);
      const use = await store.usage('cst', { from: '2026-11' });
      assert.deepEqual([use.words, use.checked, use.unchecked], [100, 1, 2]);
    });

    test('none without a running subscription, for a free workspace, an empty text, over the budget, or while the AI is off', async () => {
      assert.equal((await reserve('a short text')).reason, 'PLAN_ENDED');
      for (const status of ['pending', 'suspended', 'cancelled', 'expired']) {
        await pool({ status });
        assert.equal((await reserve('a short text')).reason, 'PLAN_ENDED', status);
      }
      await pool({ startsAt: new Date(NOW + DAY_MS) });
      assert.equal((await reserve('a short text')).reason, 'PLAN_ENDED', 'not started yet');
      await pool();
      assert.equal((await reserve('a short text', { now: NOW + 31 * DAY_MS })).reason, 'PLAN_ENDED', 'ended');
      assert.equal((await reserve('a short text', { group: { collegeId: null } })).reason, 'NO_PLAN');
      assert.equal((await reserve('   ')).reason, 'TOO_SHORT');
      assert.equal((await reserve(words(100), { budget: 150 })).reason, 'TOO_LONG');
      process.env.FLAG_AI_CHECKS_AVAILABLE = 'false';
      try {
        assert.equal((await reserve('a short text')).reason, 'AI_OFF');
      } finally {
        process.env.FLAG_AI_CHECKS_AVAILABLE = 'true';
      }
      assert.equal((await s1()).wordsReserved, 0);
    });

    test('students in a workspace the lecturer filled by hand take seats; an assignment counted them when they joined', async () => {
      await pool();
      const own = { collegeId: 'cst', lecturerIds: ['le-1'], memberIds: ['s1', 's2', 'le-1'] };
      assert.ok((await reserve('a short text', { group: own })).words);
      assert.equal((await reserve('a short text', { group: { ...own, memberIds: ['s1', 's3'] } })).reason, 'STUDENT_LIMIT');
      assert.ok((await reserve('a short text', { group: { ...own, memberIds: ['s2'] } })).words);
      assert.ok((await reserve('a short text', { group: { ...group, memberIds: ['s4', 's5'] } })).words);
      assert.equal((await s1()).studentsCounted, 2);
    });

    test('joining: nobody is counted without a running subscription; with one, nobody past its seats', async () => {
      const take = (uids) => db.runTransaction(async (tx) => {
        const write = await takeStudentSeats(tx, db, { collegeId: 'cst', uids, now: NOW });
        if (write) write();
        return Boolean(write);
      });
      assert.equal(await take(['a', 'b', 'c']), true);
      assert.equal((await db.collection('subscriptions').get()).size, 0);
      await pool();
      assert.equal(await take(['a', 'b']), true);
      assert.equal(await take(['c']), false);
      assert.equal(await take(['a']), true, 'already counted');
      assert.equal((await s1()).studentsCounted, 2);
      assert.equal(await lecturerCovered(db, { role: 'lecturer', collegeId: 'cst' }, NOW), true);
      assert.equal(await lecturerCovered(db, { role: 'student', collegeId: 'cst' }, NOW), false);
      await pool({ status: 'pending' });
      assert.equal(await lecturerCovered(db, { role: 'lecturer', collegeId: 'cst' }, NOW), false);
    });

    test('usage over several months adds up, and keeps each month, lecturer and module apart (PEER-51)', async () => {
      await lecturer('le-1', 'one@cst.edu.bt', { collegeId: 'cst' });
      const month = (key, data) => db.doc(`usage/cst/months/${key}`).set(data);
      await month('2026-08', { words: 5_000, byLecturer: { 'le-1': 5_000 } });
      await month('2026-09', { words: 300, checked: 2, unchecked: 1, byLecturer: { 'le-1': 300, gone: 0 }, byCourse: { m1: 300 } });
      await month('2026-11', { words: 500, checked: 4, byLecturer: { 'le-1': 100, gone: 400 } });
      const use = await store.usage('cst', { from: '2026-09', to: '2026-11' });
      assert.deepEqual([use.words, use.checked, use.unchecked], [800, 6, 1]);
      assert.deepEqual(use.byLecturer.map((l) => [l.uid, l.name, l.words]), [['le-1', 'le-1', 400], ['gone', 'Former lecturer', 400]]);
      assert.deepEqual(use.byCourse.map((c) => [c.id, c.name, c.words]), [['m1', 'Deleted module', 300]]);
      assert.deepEqual(use.byMonth.map((m) => [m.month, m.words]), [['2026-09', 300], ['2026-10', 0], ['2026-11', 500]]);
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

  test('settings save, record which fields changed, and keep what PEER-74 adds', async () => {
    const settings = { accountName: 'Peerlytics', accountNumber: '200123456', bank: 'Bank of Bhutan', dueDays: 14, invoiceNote: 'Thank you.', refundPolicy: 'Within 7 days.' };
    const first = await store.saveSettings(settings, actor);
    assert.equal(first.changed.length, 6);
    await db.doc('paymentSettings/current').update({ exchangeRate: 84 });
    const second = await store.saveSettings({ ...settings, dueDays: 7, reason: 'Shorter' }, actor);
    assert.deepEqual(second.changed, ['dueDays']);
    const saved = (await db.doc('paymentSettings/current').get()).data();
    assert.deepEqual([saved.dueDays, saved.exchangeRate, saved.updatedBy, saved.updatedByName], [7, 84, actor.uid, actor.name]);
    assert.deepEqual((await store.saveSettings({ ...settings, dueDays: 7 }, actor)).changed, []);
    // The due date of a new invoice follows it.
    const { invoice } = await store.createSubscription({ collegeId: 'cst', planId: 'sem', seats: 1, startOn: '2026-11-01', endOn: '2027-03-31' }, actor);
    assert.equal((await db.doc(`invoices/${invoice}`).get()).get('dueOn'), '2026-11-22');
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
    await store.editAccount('lec-1', { name: 'Karma Wangdi' }, collegeAdmin);
    assert.equal((await db.doc('users/lec-1').get()).get('name'), 'Karma Wangdi');
    assert.equal((await auth.getUser('lec-1')).displayName, 'Karma Wangdi');

    for (const uid of ['lec-other', 'stu-1', 'nobody']) {
      await assert.rejects(store.deleteAccount(uid, { reason: 'Not mine' }, collegeAdmin), { code: uid === 'nobody' ? 'USER_NOT_FOUND' : 'LECTURER_NOT_FOUND' });
    }
    await assert.rejects(store.editAccount('ca-1', { name: 'Me' }, collegeAdmin), { code: 'CANNOT_CHANGE_SELF' });
  });

  test('deleting a lecturer frees the invite, and leaves workspaces without them', async () => {
    await account('lec-1', 'lecturer', 'cst');
    await db.doc('lecturerInvites/lec-1@cst.edu.bt').set({ collegeId: 'cst' });
    await db.doc('groups/g1').set({ name: 'Team', memberIds: ['stu-1'], lecturerIds: ['lec-1', 'lec-2'], submittedToLecturers: ['lec-1'] });
    await db.doc('reports/r1').set({ groupId: 'g1', userId: 'stu-1' });

    assert.deepEqual(await store.deleteAccount('lec-1', { reason: 'Left the college' }, collegeAdmin), { uid: 'lec-1', deleted: true });
    await assert.rejects(auth.getUser('lec-1'), { code: 'auth/user-not-found' });
    assert.equal((await db.doc('users/lec-1').get()).exists, false);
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

  test('edit: name, type and domain; the domain moves; names on subscriptions and invitations follow, invoices keep theirs', async () => {
    await db.doc('collegeDomains/cst.edu.bt').set({ collegeId: 'cst', name: 'CST' });
    for (const id of ['s1', 's2']) await db.doc(`subscriptions/${id}`).set({ kind: 'semester', collegeId: 'cst', collegeName: 'College of Science and Technology', status: 'active' });
    await db.doc('invoices/PL-2026-0001').set({ collegeId: 'cst', collegeName: 'College of Science and Technology', status: 'paid' });
    await store.invite('cst', 'new@cst.edu.bt', actor);
    const out = await store.updateCollege('cst', { name: 'CST Phuentsholing', type: 'college', emailDomain: 'cst.rub.edu.bt', reason: 'New domain' }, actor);
    assert.deepEqual(out.changed, ['name', 'emailDomain']);
    assert.equal((await db.doc('colleges/cst').get()).get('emailDomain'), 'cst.rub.edu.bt');
    assert.equal((await db.doc('collegeDomains/cst.edu.bt').get()).exists, false);
    assert.equal((await db.doc('collegeDomains/cst.rub.edu.bt').get()).get('collegeId'), 'cst');
    for (const id of ['s1', 's2']) assert.equal((await db.doc(`subscriptions/${id}`).get()).get('collegeName'), 'CST Phuentsholing');
    assert.equal((await db.doc('invoices/PL-2026-0001').get()).get('collegeName'), 'College of Science and Technology');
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
    const sub = db.doc('subscriptions/s1');
    await sub.set({ kind: 'semester', collegeId: 'cst', status: 'active', startsAt: new Date(NOW - DAY_MS), endsAt: new Date(NOW + DAY_MS) });
    await refuse('PLAN_RUNNING');
    await sub.update({ startsAt: new Date(NOW + DAY_MS), endsAt: new Date(NOW + 9 * DAY_MS) }); // paid for, starts later
    await refuse('PLAN_RUNNING');
    await sub.update({ status: 'suspended' });
    await refuse('PLAN_RUNNING');
    await sub.update({ status: 'cancelled' });
    await db.doc('invoices/PL-2026-0001').set({ collegeId: 'cst', status: 'unpaid' });
    await refuse('PAYMENT_PENDING');
    await db.doc('invoices/PL-2026-0001').update({ status: 'void' });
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

  test('remove: the admin becomes a free account; invitations and domain go; subscriptions and invoices stay', async () => {
    await auth.createUser({ uid: 'ca-1', email: 'ca@cst.edu.bt' });
    await auth.setCustomUserClaims('ca-1', { role: 'collegeAdmin', collegeId: 'cst' });
    await db.doc('collegeDomains/cst.edu.bt').set({ collegeId: 'cst', name: 'CST' });
    await db.doc('subscriptions/s1').set({ kind: 'semester', collegeId: 'cst', status: 'expired' });
    await db.doc('invoices/PL-2026-0001').set({ collegeId: 'cst', status: 'paid', totalNu: 100 });
    await store.invite('cst', 'new@cst.edu.bt', actor);

    const out = await store.removeCollege('cst', { reason: 'Closed down' }, actor);
    assert.deepEqual(out, { id: 'cst', removed: true, adminsMadeStudents: 1 });
    assert.equal((await db.doc('colleges/cst').get()).exists, false);
    assert.equal((await db.doc('collegeDomains/cst.edu.bt').get()).exists, false);
    assert.equal((await db.doc('lecturerInvites/new@cst.edu.bt').get()).exists, false);
    assert.equal((await db.doc('subscriptions/s1').get()).exists, true);
    assert.equal((await db.doc('invoices/PL-2026-0001').get()).exists, true);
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
  const PILOT = { name: 'Pilot College', type: 'college', email: 'head@pilot.bt', seats: 50, wordsPerStudent: 2_000, days: 30 };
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
    await db.doc(`usage/${id}/months/2026-11`).set({ words: 1 });
    await db.doc('invoices/PL-2026-0099').set({ collegeId: id, status: 'paid', totalNu: 10, payment: { bankRef: 'PILOTREF1' } });
    await db.doc('paymentJournals/PILOTREF1').set({ paymentId: 'PL-2026-0099', collegeId: id });
    return id;
  }
  const INSIDE = ['classes/pc', 'classes/pc/members/p-stud', 'studentClasses/p-stud', 'courses/pm', 'courses/pm/announcements/a', 'assignments/pa', 'groups/pg', 'groups/pg/files/pf',
    'documents/pf', 'collabDocs/group:pg:file:pf', 'reports/pr', 'submissions/ps', 'analytics/pg/members/p-stud', 'joinCodes/AAAA1111', 'joinCodes/BBBB2222', 'joinCodes/CCCC3333', 'invoices/PL-2026-0099', 'paymentJournals/PILOTREF1'];

  test('starting one makes the institution, its free subscription with a word pool and the admin’s invitation', async () => {
    const out = await store.createPilot(PILOT, actor);
    assert.equal(out.emailed, true);
    const subs = (await db.collection('subscriptions').where('collegeId', '==', out.id).get()).docs.map((d) => d.data());
    assert.deepEqual(subs.map((s) => [s.kind, s.source, s.seats, s.wordsTotal, s.status, s.plan.pricePerStudent, toMillis(s.endsAt)]), [['semester', 'pilot', 50, 100_000, 'active', 0, NOW + 30 * DAY_MS]]);
    assert.equal(await lecturerCovered(db, { role: 'lecturer', collegeId: out.id }, NOW), true);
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
    await db.doc('invoices/PL-2026-0100').set({ collegeId: 'cst', status: 'paid', totalNu: 10 });
    const subIds = (await db.collection('subscriptions').where('collegeId', '==', id).get()).docs.map((d) => d.id);
    assert.equal(subIds.length, 1);
    // PEER-54: feedback from its people goes with them; other feedback stays.
    await db.doc('feedback/f-pilot').set({ uid: 'p-stud', collegeId: id, message: 'x' });
    await db.doc('feedback/f-other').set({ uid: 'other-stud', collegeId: 'cst', message: 'y' });
    const out = await store.removePilot(id, { reason: 'Finished', everyone: true }, actor);
    assert.equal(await exists('feedback/f-pilot'), false);
    assert.equal(await exists('feedback/f-other'), true);
    assert.deepEqual([out.accounts, out.keptAccounts, out.classes, out.payments], [4, 1, 1, 1]);
    for (const path of [...INSIDE, 'groups/own', `colleges/${id}`, `subscriptions/${subIds[0]}`, `usage/${id}/months/2026-11`, `colleges/${id}/students/p-added`, `classNames/c:${id}|1IT`, 'lecturerInvites/head@pilot.bt']) {
      assert.equal(await exists(path), false, path);
    }
    for (const uid of ['p-admin', 'p-lect', 'p-stud', 'p-added']) assert.deepEqual([uid, await signedUp(uid), await exists(`users/${uid}`)], [uid, false, false]);
    assert.equal(await signedUp('other-stud'), true);
    for (const path of ['users/other-stud', 'studentClasses/other-stud', 'classes/cc', 'groups/pg2', 'documents/keep', 'invoices/PL-2026-0100', 'colleges/cst']) assert.equal(await exists(path), true, path);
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

  test('PEER-73: the old billing records go, and nothing of the new model', async () => {
    await db.doc('plans/old').set({ name: 'College · 20 seats', price: 25000, days: 365 });
    await db.doc('subscriptions/cst').set({ status: 'active', planName: 'College · 20 seats' });
    await db.doc('subscriptions/cst/notes/x').set({ a: 1 });
    await db.doc('subscriptions/s1').set({ kind: 'semester', collegeId: 'cst', status: 'active' });
    await db.doc('payments/a').set({ collegeId: 'cst', journalNo: 'JN1', status: 'approved' });
    await db.doc('paymentJournals/JN1').set({ paymentId: 'a' });
    await db.doc('paymentJournals/JN2').set({ paymentId: 'PL-2026-0001' });
    await db.doc('colleges/cst/seats/le-1').set({ uid: 'le-1' });
    await db.doc('groups/g1/aiChecks/f1').set({ status: 'ready' });
    await db.doc('usage/cst/periods/p1').set({ checks: 1 });
    await db.doc('usage/cst/years/2026').set({ students: 1 });
    await db.doc('usage/cst/months/2026-11').set({ words: 10 });
    await db.doc('paymentSettings/current').set({ bank: 'Bank of Bhutan', graceDays: 7, checkPrice: 100, paymentApps: ['mBoB'], verificationMessage: 'Soon' });

    const out = await store.clearLegacy({ reason: 'All tests' }, actor);
    assert.deepEqual(out, { plans: 1, subscriptions: 1, payments: 1, seats: 1, counters: 2, checks: 1 });
    for (const path of ['plans/old', 'subscriptions/cst', 'subscriptions/cst/notes/x', 'payments/a', 'paymentJournals/JN1', 'colleges/cst/seats/le-1', 'groups/g1/aiChecks/f1', 'usage/cst/periods/p1', 'usage/cst/years/2026']) {
      assert.equal(await exists(path), false, path);
    }
    for (const path of ['plans/sem', 'subscriptions/s1', 'paymentJournals/JN2', 'usage/cst/months/2026-11', 'colleges/cst']) assert.equal(await exists(path), true, path);
    const settings = (await db.doc('paymentSettings/current').get()).data();
    assert.deepEqual(Object.keys(settings), ['bank']);
    assert.equal((await auditActions()).at(-1), 'Old billing records deleted');
  });
});
