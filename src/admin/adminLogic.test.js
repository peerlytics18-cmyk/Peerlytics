import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountNameError,
  auditChoices,
  auditCsvRows,
  auditRows,
  collegeFormErrors,
  dayRange,
  deleteAccountErrors,
  reasonError,
  roleChangeErrors,
  successorError,
  successorOptions,
  userCsvRows,
  userRows,
} from './adminLogic.js';
import { ADMIN_HOME, ADMIN_NAV, activeNavId, resolveAdminView } from './nav.js';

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
  assert.equal(resolveAdminView('student', 'ca-overview'), null);
  // PEER-73: old addresses open the screens that replaced them.
  assert.equal(resolveAdminView('superAdmin', 'sa-queue'), 'sa-invoices');
  assert.equal(resolveAdminView('collegeAdmin', 'ca-renew'), 'ca-plan');
  assert.equal(activeNavId('ca-plan'), 'ca-plan');
  assert.equal(activeNavId('sa-invoices'), 'sa-invoices');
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

test('college and reason forms', () => {
  assert.deepEqual(collegeFormErrors({ name: 'CST', emailDomain: 'cst.edu.bt' }), {});
  assert.deepEqual(collegeFormErrors({ name: 'Yangchenphug HSS', emailDomain: '' }), {});
  assert.ok(collegeFormErrors({ name: 'CST', emailDomain: 'cst' }).emailDomain);
  assert.ok(reasonError('  '));
  assert.equal(reasonError('Refunded'), '');
});
