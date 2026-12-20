import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountNameError,
  deleteAccountErrors,
  roleChangeErrors,
  collegeFormErrors,
  needsAttention,
  paymentCounts,
  paymentCsvRows,
  paymentFormErrors,
  planTooSmall,
  paymentRows,
  planFormErrors,
  planPayload,
  reasonError,
  settingsFormErrors,
  accountNumberChanged,
  paymentAppsError,
  paymentCheck,
  planHeadline,
  superHome,
  answeredPayments,
  NEW_PILOT,
  pilotFormErrors,
  pilotPayload,
  auditChoices,
  auditCsvRows,
  auditRows,
  dayRange,
  userCsvRows,
  waitingFor,
  subscriptionRows,
  userRows, successorError, successorOptions
} from './adminLogic.js';
import { ADMIN_HOME, ADMIN_NAV, activeNavId, resolveAdminView } from './nav.js';
import { DAY_MS } from '../utils/billing.js';

const NOW = Date.UTC(2026, 10, 15, 12);
const pay = (id, status, at, extra = {}) => ({ id, status, submittedAt: { toMillis: () => at }, journalNo: `JN${id}`, reference: `PL-${id}`, amount: 100, ...extra });

test('payments: counts per tab, search by journal or reference, pending oldest first', () => {
  const list = [pay('A1', 'pending', 3), pay('B2', 'pending', 1), pay('C3', 'approved', 2), pay('D4', 'rejected', 5)];
  assert.deepEqual(paymentCounts(list), { pending: 2, approved: 1, rejected: 1 });
  assert.deepEqual(paymentRows(list, 'pending').map((p) => p.id), ['B2', 'A1']);
  assert.deepEqual(paymentRows(list, 'pending', 'jna1').map((p) => p.id), ['A1']);
  assert.deepEqual(paymentRows(list, 'pending', 'pl-b2').map((p) => p.id), ['B2']);
  assert.deepEqual(paymentRows(list, 'approved', 'zzz'), []);
});

test('subscriptions: state per row and filters', () => {
  const subs = [
    { collegeName: 'B', status: 'active', endsAt: NOW + 40 * DAY_MS },
    { collegeName: 'A', status: 'active', endsAt: NOW + 2 * DAY_MS },
    { collegeName: 'C', status: 'revoked', endsAt: NOW + 40 * DAY_MS },
  ];
  const rows = subscriptionRows(subs, { now: NOW });
  assert.deepEqual(rows.map((r) => [r.collegeName, r.state.status]), [['A', 'ending'], ['B', 'active'], ['C', 'revoked']]);
  assert.deepEqual(subscriptionRows(subs, { now: NOW, filter: 'revoked' }).map((r) => r.collegeName), ['C']);
});

test('CSV rows carry the plan name and the review', () => {
  const [row] = paymentCsvRows([pay('1', 'rejected', NOW, { plan: { name: 'College' }, reason: 'No match', reviewerName: 'Sa', collegeName: 'CST' })]);
  assert.equal(row.plan, 'College');
  assert.equal(row.reason, 'No match');
  assert.equal(row.submitted, '2026-11-15');
});

test('plan, settings, college and reason forms', () => {
  assert.deepEqual(planFormErrors({ name: 'College', price: '25000', days: '365', seats: '20', students: '400', aiPerMonth: '4000' }), {});
  assert.deepEqual(Object.keys(planFormErrors({ name: '', price: '-1', days: '0', seats: '1.5', students: '0', aiPerMonth: '' })).sort(), ['aiPerMonth', 'days', 'name', 'price', 'seats', 'students']);
  assert.deepEqual(planPayload({ name: ' X ', price: '1', days: '2', seats: '3', students: '5', aiPerMonth: '4' }), { name: 'X', price: 1, days: 2, seats: 3, students: 5, aiPerMonth: 4, hidden: false });
  const settings = { accountName: 'Peerlytics', accountNumber: '200 123 456', bank: 'BoB', verificationMessage: 'Within a day', graceDays: '7', checkPrice: '100', refundPolicy: 'Seven days.' };
  assert.deepEqual(settingsFormErrors(settings, settings), {});
  assert.ok(settingsFormErrors({ ...settings, graceDays: '31' }, settings).graceDays);
  assert.ok(settingsFormErrors({ ...settings, checkPrice: '0' }).checkPrice);
  assert.ok(settingsFormErrors({ ...settings, accountNumber: 'abc' }).accountNumber);
  assert.deepEqual(collegeFormErrors({ name: 'CST', emailDomain: 'cst.edu.bt' }), {});
  assert.deepEqual(collegeFormErrors({ name: 'Yangchenphug HSS', emailDomain: '' }), {});
  assert.ok(collegeFormErrors({ name: 'CST', emailDomain: 'cst' }).emailDomain);
  assert.ok(reasonError('  '));
  assert.equal(reasonError('Refunded'), '');
});

test('payment details: journal, exact amount, method, date not in the future, confirmation', () => {
  const plan = { price: 25000 };
  const ok = { journalNo: 'jn84111520', amount: '25000', method: 'mBoB (Bank of Bhutan)', paidOn: '2026-11-05', reference: 'PL-7KQD', confirmed: true };
  assert.deepEqual(paymentFormErrors(ok, plan, '2026-11-15'), {});
  const bad = paymentFormErrors({ ...ok, journalNo: 'x', amount: '100', method: '', paidOn: '2026-12-01', confirmed: false }, plan, '2026-11-15');
  assert.deepEqual(Object.keys(bad).sort(), ['amount', 'confirmed', 'journalNo', 'method', 'paidOn']);
});

test('needs attention: pending payment, plan state and lecturers without seats', () => {
  const items = needsAttention({
    state: { status: 'ending', daysLeft: 1 },
    withoutSeat: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }],
    pendingPayment: { journalNo: 'JN1', amount: 25000 },
    seatsFree: 2,
  });
  assert.deepEqual(items.map((i) => i.title), [
    'A payment is being checked.',
    'Your plan ends in 1 day.',
    'A has no seat.',
    'B has no seat.',
    'C has no seat.',
    '1 more lecturers have no seat.',
  ]);
  assert.deepEqual(needsAttention({ state: { status: 'active', daysLeft: 90 } }), []);
  const running = (usage) => needsAttention({ state: { status: 'active', daysLeft: 90 }, usage }).map((i) => [i.tone, i.go]);
  assert.deepEqual(running({ checks: 80, limit: 100, students: 10, studentLimit: 100 }), [['warn', 'ca-usage']]);
  assert.deepEqual(running({ checks: 100, limit: 100, students: 100, studentLimit: 100 }), [['bad', 'ca-usage'], ['bad', 'ca-plan']]);
  // No plan: one item to choose a plan, no per-lecturer seat items.
  assert.deepEqual(
    needsAttention({ state: { status: 'none', daysLeft: null }, withoutSeat: [{ name: 'A' }] }).map((i) => i.title),
    ['You have no plan yet.']
  );
});

test('users: legacy admin shows as superAdmin, college names and search', () => {
  const rows = userRows(
    [{ id: 'b', name: 'Bea', email: 'b@x', role: 'admin' }, { id: 'a', name: 'Al', email: 'al@cst', role: 'lecturer', collegeId: 'cst', suspended: true }],
    [{ id: 'cst', name: 'CST' }],
    ''
  );
  assert.deepEqual(rows.map((r) => [r.uid, r.role, r.college, r.suspended]), [['a', 'lecturer', 'CST', true], ['b', 'superAdmin', '—', false]]);
  assert.deepEqual(userRows(rows, [], 'BEA').map((r) => r.uid), ['b']);
});

test('nav: each role has its own home; unknown screens fall back to it', () => {
  assert.equal(resolveAdminView('collegeAdmin', 'sa-queue'), ADMIN_HOME.collegeAdmin);
  assert.equal(resolveAdminView('superAdmin', 'ca-overview'), ADMIN_HOME.superAdmin);
  assert.equal(resolveAdminView('collegeAdmin', 'ca-renew'), 'ca-renew');
  assert.equal(resolveAdminView('student', 'ca-overview'), null);
  assert.equal(activeNavId('ca-renew'), 'ca-plan');
  const ids = Object.values(ADMIN_NAV).flat().filter((i) => i.id).map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('a role change needs a real change, a college for lecturers and college admins, and a reason (PEER-35)', () => {
  const student = { role: 'student', collegeId: null };
  assert.deepEqual(roleChangeErrors({ row: student, role: 'lecturer', collegeId: '', reason: 'Hired' }), { collegeId: 'Choose the college.' });
  assert.deepEqual(roleChangeErrors({ row: student, role: 'lecturer', collegeId: 'cst', reason: 'Hired' }), {});
  assert.deepEqual(roleChangeErrors({ row: student, role: 'student', collegeId: '', reason: 'x' }), {
    role: 'Choose a different role or college.',
    reason: 'Give a reason (at least 3 characters).',
  });
  const lecturer = { role: 'lecturer', collegeId: 'cst' };
  assert.ok(roleChangeErrors({ row: lecturer, role: 'lecturer', collegeId: 'cst', reason: 'Moved' }).role);
  assert.deepEqual(roleChangeErrors({ row: lecturer, role: 'lecturer', collegeId: 'gcit', reason: 'Moved' }), {});
  assert.deepEqual(roleChangeErrors({ row: lecturer, role: 'student', collegeId: 'cst', reason: 'Left' }), {});
});

test('an account name must be new, not empty and at most 100 characters (PEER-35)', () => {
  assert.equal(accountNameError('  ', 'A'), 'Enter a name.');
  assert.equal(accountNameError('x'.repeat(101), 'A'), 'Use 100 characters or fewer.');
  assert.equal(accountNameError(' Pema ', 'Pema'), 'Enter a different name.');
  assert.equal(accountNameError('Pema Dorji', 'Pema'), '');
});

test('deleting an account needs a reason and the email typed back (PEER-35)', () => {
  assert.deepEqual(deleteAccountErrors({ reason: 'Left', confirm: ' Pema@CST.edu.bt ', email: 'pema@cst.edu.bt' }), {});
  assert.deepEqual(deleteAccountErrors({ reason: '', confirm: 'other@cst.edu.bt', email: 'pema@cst.edu.bt' }), {
    reason: 'Give a reason (at least 3 characters).',
    confirm: 'Type their email address exactly.',
  });
  assert.ok(deleteAccountErrors({ reason: 'Left', confirm: '', email: '' }).confirm);
});

test('payment settings: a new account number is typed twice; the app list is checked (PEER-36)', () => {
  const saved = { accountName: 'Peerlytics', accountNumber: '200 123 456', bank: 'BoB', verificationMessage: 'Within a day', graceDays: '7', checkPrice: '100', refundPolicy: 'Within 7 days.' };
  // The same account written differently is not a change, so no second copy is needed.
  assert.equal(accountNumberChanged({ accountNumber: '200-123-456' }, saved), false);
  assert.deepEqual(settingsFormErrors({ ...saved, accountNumber: '200123456' }, saved), {});
  // A different account needs the second copy, and it must match.
  const changed = { ...saved, accountNumber: '200123457' };
  assert.equal(settingsFormErrors(changed, saved).accountNumberConfirm, 'Type the same account number again.');
  assert.equal(settingsFormErrors({ ...changed, accountNumberConfirm: '200 123 456' }, saved).accountNumberConfirm, 'Type the same account number again.');
  assert.deepEqual(settingsFormErrors({ ...changed, accountNumberConfirm: '200-123-457' }, saved), {});
  // Nothing saved yet: the first account number is typed twice too.
  assert.ok(settingsFormErrors(saved, null).accountNumberConfirm);

  assert.equal(paymentAppsError([]), 'Keep at least one app.');
  assert.equal(paymentAppsError(['mBoB', ' ']), 'Each app needs a name.');
  assert.equal(paymentAppsError(['mBoB', 'MBOB']), 'Each app can be listed once.');
  assert.equal(paymentAppsError(['x'.repeat(61)]), 'Keep each name to 60 characters.');
  assert.equal(paymentAppsError(Array.from({ length: 16 }, (_, i) => `App ${i}`)), 'Use at most 15 apps.');
  assert.equal(paymentAppsError(['mBoB', 'ePay']), '');
  assert.equal(settingsFormErrors({ ...saved, paymentApps: [] }, saved).paymentApps, 'Keep at least one app.');
});

test('verify payments: how long a payment waited, and whether the amount is the plan price (PEER-36)', () => {
  const now = Date.UTC(2026, 10, 15, 12);
  assert.equal(waitingFor(now - 20_000, now), 'just now');
  assert.equal(waitingFor(now - 25 * 60_000, now), '25 min');
  assert.equal(waitingFor(now - 3 * 3_600_000, now), '3 h');
  assert.equal(waitingFor(now - 26 * 3_600_000, now), '1 day');
  assert.equal(waitingFor(now - 5 * 86_400_000, now), '5 days');
  assert.equal(waitingFor(null, now), '');
  assert.deepEqual(paymentCheck({ amount: 25000, plan: { price: 25000 } }), { amount: 25000, expected: 25000, amountMatches: true });
  assert.equal(paymentCheck({ amount: 100, plan: { price: 150 } }).amountMatches, false);
  assert.deepEqual(paymentCheck({ amount: 100 }), { amount: 100, expected: null, amountMatches: false });
});

test('users: filter by role, institution and status, and the CSV rows (PEER-36)', () => {
  const users = [
    { id: 'a', name: 'Ann', email: 'a@x', role: 'lecturer', collegeId: 'cst' },
    { id: 'b', name: 'Bo', email: 'b@x', role: 'student', suspended: true },
    { id: 'c', name: 'Cy', email: 'c@x' },
  ];
  const colleges = [{ id: 'cst', name: 'CST' }];
  const ids = (f) => userRows(users, colleges, '', f).map((u) => u.uid);
  assert.deepEqual(ids({}), ['a', 'b', 'c']);
  assert.deepEqual(ids({ role: 'lecturer' }), ['a']);
  assert.deepEqual(ids({ role: 'none' }), ['c']);
  assert.deepEqual(ids({ collegeId: 'cst' }), ['a']);
  assert.deepEqual(ids({ collegeId: 'none' }), ['b', 'c']);
  assert.deepEqual(ids({ status: 'suspended' }), ['b']);
  assert.deepEqual(ids({ status: 'active', role: 'student' }), []);
  assert.deepEqual(userCsvRows(userRows(users, colleges)), [
    { name: 'Ann', email: 'a@x', role: 'Lecturer', college: 'CST', status: 'Active' },
    { name: 'Bo', email: 'b@x', role: 'Student', college: '', status: 'Suspended' },
    { name: 'Cy', email: 'c@x', role: 'Not chosen', college: '', status: 'Active' },
  ]);
});

test('audit log: choices, filters, day range and CSV rows (PEER-36)', () => {
  const at = (iso) => ({ toMillis: () => Date.parse(iso) });
  const entries = [
    { id: '1', action: 'Payment approved', actorName: 'Sa', target: 'CST · JN1', reason: 'Matched', at: at('2026-11-02T10:30:00Z') },
    { id: '2', action: 'Role changed', actorName: 'Sa', target: 'Ann', reason: 'Hired', at: at('2026-11-01T08:00:00Z') },
    { id: '3', action: 'Payment approved', actorUid: 'u9', target: 'GCIT · JN2', at: at('2026-10-30T00:00:00Z') },
  ];
  assert.deepEqual(auditChoices(entries), { actions: ['Payment approved', 'Role changed'], people: ['Sa', 'u9'] });
  assert.deepEqual(auditRows(entries, { action: 'Payment approved' }).map((e) => e.id), ['1', '3']);
  assert.deepEqual(auditRows(entries, { person: 'u9' }).map((e) => e.id), ['3']);
  assert.deepEqual(auditRows(entries, { search: 'hired' }).map((e) => e.id), ['2']);
  assert.deepEqual(dayRange('2026-11-01', '2026-11-01'), { start: Date.parse('2026-11-01T00:00:00Z'), end: Date.parse('2026-11-02T00:00:00Z'), error: '' });
  assert.deepEqual(dayRange('', ''), { start: null, end: null, error: '' });
  assert.equal(dayRange('2026-11-05', '2026-11-01').error, 'The start date is after the end date.');
  assert.deepEqual(auditCsvRows([entries[0], entries[2]]), [
    { at: '2026-11-02 10:30', action: 'Payment approved', target: 'CST · JN1', actor: 'Sa', reason: 'Matched' },
    { at: '2026-10-30 00:00', action: 'Payment approved', target: 'GCIT · JN2', actor: 'u9', reason: '' },
  ]);
});

test('college home: the plan banner says how long is left and what to do (PEER-36)', () => {
  assert.deepEqual(planHeadline({ status: 'active', daysLeft: 120 }, 'College 20'), { tone: 'ok', title: 'College 20: 120 days left', text: 'Your lecturers can use Peerlytics with their seats.', action: 'See plan' });
  assert.equal(planHeadline({ status: 'ending', daysLeft: 1 }).title, '1 day left');
  assert.equal(planHeadline({ status: 'ending', daysLeft: 5 }).tone, 'warn');
  assert.equal(planHeadline({ status: 'grace', daysLeft: -2 }).action, 'Renew');
  assert.equal(planHeadline({ status: 'expired' }).tone, 'bad');
  assert.equal(planHeadline({ status: 'none' }).title, 'No plan yet');
  assert.equal(planHeadline(null).action, 'Choose a plan');
});

test('super admin home: waiting work oldest first, plans ending soon or in grace, the to-do list (PEER-36)', () => {
  const now = Date.UTC(2026, 10, 15, 12);
  const ts = (ms) => ({ toMillis: () => ms });
  const day = 86_400_000;
  const out = superHome({
    pending: [{ id: 'p2', submittedAt: ts(now - 2 * 3_600_000) }, { id: 'p1', submittedAt: ts(now - 3 * day) }],
    requests: [{ id: 'r1', createdAt: ts(now - 30 * 60_000) }],
    subs: [
      { id: 'a', status: 'active', endsAt: ts(now + 100 * day) },
      { id: 'b', status: 'active', endsAt: ts(now + 10 * day) },
      { id: 'c', status: 'active', endsAt: ts(now - day) },
      { id: 'd', status: 'revoked', endsAt: ts(now + day) },
    ],
    graceDays: 7,
    now,
  });
  assert.deepEqual(out.payments.map((p) => p.id), ['p1', 'p2']);
  assert.deepEqual(out.plans.map((s) => [s.id, s.state.status]), [['c', 'grace'], ['b', 'active']]);
  assert.deepEqual(out.todo.map((t) => [t.title, t.go]), [
    ['2 payments to check', 'sa-queue'],
    ['1 institution request', 'sa-colleges'],
    ['1 plan in grace', 'sa-subs'],
    ['1 plan ends within 14 days', 'sa-subs'],
  ]);
  assert.equal(out.todo[0].text, 'The oldest has waited 3 days.');
  assert.deepEqual(superHome({}).todo, []);
});

test('PEER-41: who can take over a leaving lecturer: active lecturers of the same college, not them', () => {
  const people = [
    { uid: 'a', name: 'Zangmo', role: 'lecturer', collegeId: 'cst' },
    { uid: 'b', name: 'Karma', role: 'lecturer', collegeId: 'cst' },
    { uid: 'c', name: 'Other college', role: 'lecturer', collegeId: 'gcit' },
    { uid: 'd', name: 'Student', role: 'student', collegeId: 'cst' },
    { uid: 'e', name: 'Suspended', role: 'lecturer', collegeId: 'cst', suspended: true },
    { uid: 'f', email: 'f@cst.edu.bt', role: 'lecturer', collegeId: 'cst' },
  ];
  assert.deepEqual(successorOptions(people, { uid: 'a', collegeId: 'cst' }).map((o) => o.name), ['f@cst.edu.bt', 'Karma']);
  // The college admin's own list has no role or college: everyone in it is a lecturer there.
  assert.deepEqual(successorOptions([{ uid: 'a', name: 'A' }, { uid: 'b', name: 'B' }], { uid: 'a' }).map((o) => o.uid), ['b']);
  assert.equal(successorError(true, ''), 'Choose who takes over their classes and modules.');
  assert.equal(successorError(true, 'b'), '');
  assert.equal(successorError(false, ''), '');
});

test('pilots: the form, what is sent, and which payments count as tests (PEER-52)', () => {
  assert.deepEqual(Object.keys(pilotFormErrors(NEW_PILOT)).sort(), ['email', 'name']);
  const form = { ...NEW_PILOT, name: ' CST ', email: ' Head@CST.edu.bt ' };
  assert.deepEqual(pilotFormErrors(form), {});
  assert.ok(pilotFormErrors({ ...form, days: '366' }).days);
  assert.ok(pilotFormErrors({ ...form, seats: '0' }).seats);
  assert.deepEqual(pilotPayload(form), { name: 'CST', type: 'college', email: 'head@cst.edu.bt', days: 30, seats: 10, students: 100, aiPerMonth: 100 });
  assert.deepEqual(answeredPayments([pay('1', 'approved', 1), pay('2', 'rejected', 1), pay('3', 'pending', 1)]), { count: 2, approved: 1, total: 100 });
});

test('PEER-72: a plan with fewer seats than are in use cannot be chosen', () => {
  assert.equal(planTooSmall({ seats: 5 }, 3), null);
  assert.equal(planTooSmall({ seats: 3 }, 3), null);
  assert.equal(planTooSmall({ seats: 2 }, 3), '3 lecturers have seats and this plan has 2. Remove 1 seat on the Lecturers page first.');
  assert.equal(planTooSmall({ seats: 1 }, 4), '4 lecturers have seats and this plan has 1. Remove 3 seats on the Lecturers page first.');
  assert.equal(planTooSmall(null, 0), null);
});
