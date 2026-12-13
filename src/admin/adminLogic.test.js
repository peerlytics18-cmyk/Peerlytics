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
  paymentRows,
  planFormErrors,
  planPayload,
  reasonError,
  reportStats,
  settingsFormErrors,
  subscriptionRows,
  userRows,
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

test('reports: revenue, active subscriptions and the pending total', () => {
  const totals = { months: [{ month: '2026-10', total: 0 }, { month: '2026-11', total: 500 }], pendingCount: 2, pendingTotal: 300 };
  const subs = [{ status: 'active', endsAt: NOW + 3 * DAY_MS }, { status: 'active', endsAt: NOW + 90 * DAY_MS }, { status: 'revoked', endsAt: NOW + DAY_MS }];
  const s = reportStats({ totals, subs, now: NOW });
  assert.equal(s.revenueThisMonth, 500);
  assert.equal(s.active, 2);
  assert.equal(s.endingSoon, 1);
  assert.equal(s.pendingCount, 2);
  assert.equal(s.pendingTotal, 300);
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
  assert.deepEqual(settingsFormErrors(settings), {});
  assert.ok(settingsFormErrors({ ...settings, graceDays: '31' }).graceDays);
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
