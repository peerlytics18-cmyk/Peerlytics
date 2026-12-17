import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS } from '../utils/billing.js';
import { NO_REPORT_FILTERS, STUDENT_CHECKS, paymentReport, reportChoices, reportPeriod, usageCsvRows, usageMonths, usageView } from './reportFilters.js';

const NOW = Date.UTC(2026, 10, 15, 12);
const day = (s) => Date.parse(`${s}T10:00:00Z`);
const pay = (id, status, sent, extra = {}) => ({
  id, status, submittedAt: day(sent), amount: 100, collegeId: 'cst', collegeName: 'CST', plan: { id: 'a', name: 'Plan A' }, method: 'mBoB', ...extra,
});
const PAYMENTS = [
  pay('new', 'pending', '2026-11-10'),
  // Sent in October, approved in November: it counts in November.
  pay('nov', 'approved', '2026-10-30', { reviewedAt: day('2026-11-02'), amount: 500 }),
  pay('oct', 'approved', '2026-10-05', { reviewedAt: day('2026-10-06'), collegeId: 'gcit', collegeName: 'GCIT', plan: { id: 'b', name: 'Plan B' }, method: 'mPAY', amount: 900 }),
  pay('no', 'rejected', '2026-09-05', { reviewedAt: day('2026-09-06') }),
  pay('check', 'approved', '2026-08-01', { reviewedAt: day('2026-08-01'), collegeId: '', collegeName: 'Document: X', plan: { id: 'single-check', name: 'One AI check' }, amount: 50 }),
  pay('old', 'approved', '2024-03-01', { reviewedAt: day('2024-03-02'), amount: 70 }),
];
const SUBS = [
  { id: 'cst', collegeId: 'cst', collegeName: 'CST', planId: 'a', planName: 'Plan A', status: 'active', endsAt: NOW + 3 * DAY_MS },
  { id: 'gcit', collegeId: 'gcit', collegeName: 'GCIT', planId: 'b', planName: 'Plan B', status: 'active', endsAt: NOW + 90 * DAY_MS },
];
const report = (f) => paymentReport({ payments: PAYMENTS, subs: SUBS, filters: { ...NO_REPORT_FILTERS, ...f }, now: NOW });
const ids = (f) => report(f).rows.map((p) => p.id);

test('periods start on the first of a month, in UTC', () => {
  const start = (period) => new Date(reportPeriod({ period }, NOW).start).toISOString().slice(0, 10);
  assert.deepEqual(['month', '3m', '6m', '12m', 'year'].map(start), ['2026-11-01', '2026-09-01', '2026-06-01', '2025-12-01', '2026-01-01']);
  assert.equal(reportPeriod({ period: 'all' }, NOW).start, null);
  assert.match(reportPeriod({ period: 'custom', from: '2026-11-02', to: '2026-11-01' }, NOW).error, /after the end/);
});

test('reports: approved payments count on the day they were approved, others when sent', () => {
  assert.deepEqual(ids({}), ['new', 'nov', 'oct', 'no', 'check']);
  assert.deepEqual(ids({ period: 'month' }), ['new', 'nov']);
  assert.deepEqual(ids({ period: 'custom', from: '2026-10-06', to: '2026-11-02' }), ['nov', 'oct']);
  assert.deepEqual(ids({ period: 'custom', from: '2026-11-03', to: '2026-11-02' }), []);
  assert.equal(ids({ period: 'all' }).length, 6);
});

test('reports: institution, plan and app narrow every number together', () => {
  assert.deepEqual(ids({ college: 'gcit' }), ['oct']);
  assert.deepEqual(ids({ college: STUDENT_CHECKS }), ['check']);
  assert.deepEqual(ids({ plan: 'a', method: 'mBoB' }), ['new', 'nov', 'no']);
  const all = report({});
  assert.deepEqual([all.approvedTotal, all.approvedCount, all.pendingTotal, all.pendingCount, all.active, all.endingSoon], [1450, 3, 100, 1, 2, 1]);
  assert.deepEqual(all.byPlan.map((p) => [p.name, p.count, p.total]), [['Plan B', 1, 900], ['Plan A', 1, 500], ['One AI check', 1, 50]]);
  const pilot = { ...SUBS[1], id: 'pilot', collegeId: 'pilot', source: 'pilot' };
  assert.equal(paymentReport({ subs: [...SUBS, pilot], now: NOW }).active, 2, 'a free pilot is not counted');
  const cst = report({ college: 'cst' });
  assert.deepEqual([cst.approvedTotal, cst.pendingTotal, cst.active], [500, 100, 1]);
  assert.deepEqual(cst.byPlan.map((p) => p.id), ['a']);
});

test('reports: money over time by month, by year past 12 months, and none lost', () => {
  const six = report({}).overTime;
  assert.equal(six.unit, 'month');
  assert.deepEqual(six.rows.map((r) => [r.key, r.total]), [['2026-06', 0], ['2026-07', 0], ['2026-08', 50], ['2026-09', 0], ['2026-10', 900], ['2026-11', 500]]);
  const all = report({ period: 'all' });
  assert.equal(all.overTime.unit, 'year');
  assert.deepEqual(all.overTime.rows, [{ key: '2024', total: 70 }, { key: '2025', total: 0 }, { key: '2026', total: 1450 }]);
  assert.equal(all.overTime.rows.reduce((n, r) => n + r.total, 0), all.approvedTotal);
  // A period that ends in the future stops at this month; nothing paid at all is this month alone.
  assert.equal(report({ period: 'custom', from: '2026-10-01', to: '2030-01-01' }).overTime.rows.length, 2);
  assert.deepEqual(paymentReport({ payments: [], filters: { ...NO_REPORT_FILTERS, period: 'all' }, now: NOW }).overTime.rows, [{ key: '2026-11', total: 0 }]);
});

test('reports: choices come from payments and subscriptions, with the latest name', () => {
  const c = reportChoices([pay('1', 'pending', '2026-11-01', { plan: { id: 'a', name: 'New name' } }), ...PAYMENTS], [{ id: 'rub', collegeName: 'RUB', planId: 'z', planName: 'Granted' }]);
  assert.deepEqual(c.colleges.map((x) => x.name), ['CST', 'GCIT', 'RUB', 'Students (one AI check)']);
  assert.deepEqual(c.plans.map((x) => x.name), ['Granted', 'New name', 'One AI check', 'Plan B']);
  assert.deepEqual(c.methods, ['mBoB', 'mPAY']);
});

test('usage: the months a choice covers', () => {
  assert.deepEqual(usageMonths('2026-08', NOW), { from: '2026-08', to: '2026-08' });
  assert.deepEqual(usageMonths('3m', NOW), { from: '2026-09', to: '2026-11' });
  assert.deepEqual(usageMonths('12m', NOW), { from: '2025-12', to: '2026-11' });
  assert.deepEqual(usageMonths('year', NOW), { from: '2026-01', to: '2026-11' });
});

test('usage: one lecturer narrows the total, the months and the CSV', () => {
  const usage = {
    checks: 8,
    byLecturer: [{ uid: 'k', name: 'Karma', count: 5 }, { uid: 'p', name: 'Pema', count: 3 }],
    byMonth: [{ month: '2026-10', checks: 3, byLecturer: { k: 3 } }, { month: '2026-11', checks: 5, byLecturer: { k: 2, p: 3 } }],
  };
  assert.deepEqual(usageView(usage).months, [{ month: '2026-10', count: 3 }, { month: '2026-11', count: 5 }]);
  const pema = usageView(usage, 'p');
  assert.deepEqual([pema.checks, pema.people.length, pema.months[0].count, pema.months[1].count], [3, 1, 0, 3]);
  assert.deepEqual([usageView(usage, 'gone').checks, usageView(null).checks], [0, 0]);
  assert.deepEqual(usageCsvRows(usage).length, 3);
  assert.deepEqual(usageCsvRows(usage, 'p'), [{ month: '2026-11', lecturer: 'Pema', checks: 3 }]);
});
