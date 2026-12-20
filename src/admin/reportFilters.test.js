import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS } from '../utils/billing.js';
import { NO_REPORT_FILTERS, invoiceDay, invoiceReport, reportChoices, reportPeriod, usageCsvRows, usageMonths, usageView } from './reportFilters.js';

const NOW = Date.UTC(2026, 10, 15, 12);
const day = (s) => Date.parse(`${s}T10:00:00Z`);
const inv = (id, status, issued, extra = {}) => ({
  id, number: id, status, kind: 'subscription', issuedAt: day(issued), totalNu: 100, dueOn: '2026-12-01',
  collegeId: 'cst', collegeName: 'CST', planId: 'a', planName: 'Plan A', ...extra,
});
const paid = (paidOn, amountNu) => ({ status: 'paid', payment: { paidOn, amountNu, bankRef: 'X1' } });
const INVOICES = [
  inv('new', 'unpaid', '2026-11-10'),
  // Issued in October, paid in November: it counts in November.
  inv('nov', 'paid', '2026-10-30', { ...paid('2026-11-02', 500), totalNu: 500 }),
  inv('oct', 'paid', '2026-10-05', { ...paid('2026-10-06', 900), totalNu: 900, collegeId: 'gcit', collegeName: 'GCIT', planId: 'b', planName: 'Plan B', kind: 'topup' }),
  inv('late', 'unpaid', '2026-09-05', { dueOn: '2026-09-19' }),
  inv('void', 'void', '2026-08-01', { totalNu: 50 }),
  inv('old', 'paid', '2024-03-01', paid('2024-03-02', 70)),
];
const SUB = (id, college, plan, endsInDays, extra = {}) => ({
  id, kind: 'semester', status: 'active', collegeId: college, collegeName: college.toUpperCase(), plan: { id: plan, name: `Plan ${plan.toUpperCase()}` },
  startsAt: NOW - 30 * DAY_MS, endsAt: NOW + endsInDays * DAY_MS, ...extra,
});
const SUBS = [SUB('s1', 'cst', 'a', 3), SUB('s2', 'gcit', 'b', 90)];
const report = (f) => invoiceReport({ invoices: INVOICES, subs: SUBS, filters: { ...NO_REPORT_FILTERS, ...f }, now: NOW });
const ids = (f) => report(f).rows.map((p) => p.id);

test('periods start on the first of a month, in UTC', () => {
  const start = (period) => new Date(reportPeriod({ period }, NOW).start).toISOString().slice(0, 10);
  assert.deepEqual(['month', '3m', '6m', '12m', 'year'].map(start), ['2026-11-01', '2026-09-01', '2026-06-01', '2025-12-01', '2026-01-01']);
  assert.equal(reportPeriod({ period: 'all' }, NOW).start, null);
  assert.match(reportPeriod({ period: 'custom', from: '2026-11-02', to: '2026-11-01' }, NOW).error, /after the end/);
});

test('reports: paid invoices count on the day the money arrived, others when issued (PEER-73)', () => {
  assert.equal(invoiceDay(INVOICES[1]), Date.parse('2026-11-02T00:00:00Z'));
  assert.equal(invoiceDay(INVOICES[0]), day('2026-11-10'));
  assert.deepEqual(ids({}), ['new', 'nov', 'oct', 'late', 'void']);
  assert.deepEqual(ids({ period: 'month' }), ['new', 'nov']);
  assert.deepEqual(ids({ period: 'custom', from: '2026-10-06', to: '2026-11-02' }), ['nov', 'oct']);
  assert.deepEqual(ids({ period: 'custom', from: '2026-11-03', to: '2026-11-02' }), []);
  assert.equal(ids({ period: 'all' }).length, 6);
});

test('reports: institution, plan and kind narrow every number together; void and pilots never count', () => {
  assert.deepEqual(ids({ college: 'gcit' }), ['oct']);
  assert.deepEqual(ids({ kind: 'topup' }), ['oct']);
  assert.deepEqual(ids({ plan: 'a', kind: 'subscription' }), ['new', 'nov', 'late', 'void']);
  const all = report({});
  assert.deepEqual([all.paidTotal, all.paidCount, all.unpaidTotal, all.unpaidCount, all.overdueCount, all.running, all.endingSoon], [1400, 2, 200, 2, 1, 2, 1]);
  assert.deepEqual(all.byPlan.map((p) => [p.name, p.count, p.total]), [['Plan B', 1, 900], ['Plan A', 1, 500]]);
  const pilot = SUB('p', 'pilot', 'a', 60, { source: 'pilot' });
  const old = { id: 'legacy', collegeId: 'x', status: 'active', endsAt: NOW + DAY_MS };
  assert.equal(invoiceReport({ subs: [...SUBS, pilot, old], now: NOW }).running, 2, 'a free pilot and an old plan are not counted');
  const cst = report({ college: 'cst' });
  assert.deepEqual([cst.paidTotal, cst.unpaidTotal, cst.running], [500, 200, 1]);
  assert.deepEqual(cst.byPlan.map((p) => p.id), ['a']);
  // The amount recorded as received counts, not the total asked for.
  const short = invoiceReport({ invoices: [inv('s', 'paid', '2026-11-01', { ...paid('2026-11-03', 80) })], filters: { ...NO_REPORT_FILTERS, period: 'month' }, now: NOW });
  assert.equal(short.paidTotal, 80);
});

test('reports: money over time by month, by year past 12 months, and none lost', () => {
  const six = report({}).overTime;
  assert.equal(six.unit, 'month');
  assert.deepEqual(six.rows.map((r) => [r.key, r.total]), [['2026-06', 0], ['2026-07', 0], ['2026-08', 0], ['2026-09', 0], ['2026-10', 900], ['2026-11', 500]]);
  const all = report({ period: 'all' });
  assert.equal(all.overTime.unit, 'year');
  assert.deepEqual(all.overTime.rows, [{ key: '2024', total: 70 }, { key: '2025', total: 0 }, { key: '2026', total: 1400 }]);
  assert.equal(all.overTime.rows.reduce((n, r) => n + r.total, 0), all.paidTotal);
  // A period that ends in the future stops at this month; nothing paid at all is this month alone.
  assert.equal(report({ period: 'custom', from: '2026-10-01', to: '2030-01-01' }).overTime.rows.length, 2);
  assert.deepEqual(invoiceReport({ invoices: [], filters: { ...NO_REPORT_FILTERS, period: 'all' }, now: NOW }).overTime.rows, [{ key: '2026-11', total: 0 }]);
});

test('reports: choices come from invoices and subscriptions, with the latest name', () => {
  const c = reportChoices([inv('1', 'unpaid', '2026-11-01', { collegeName: 'CST renamed' }), ...INVOICES], [SUB('r', 'rub', 'z', 30)]);
  assert.deepEqual(c.colleges.map((x) => x.name), ['CST renamed', 'GCIT', 'RUB']);
  assert.deepEqual(c.plans.map((x) => x.name), ['Plan A', 'Plan B', 'Plan Z']);
});

test('usage: the months a choice covers', () => {
  assert.deepEqual(usageMonths('2026-08', NOW), { from: '2026-08', to: '2026-08' });
  assert.deepEqual(usageMonths('3m', NOW), { from: '2026-09', to: '2026-11' });
  assert.deepEqual(usageMonths('12m', NOW), { from: '2025-12', to: '2026-11' });
  assert.deepEqual(usageMonths('year', NOW), { from: '2026-01', to: '2026-11' });
});

test('usage: one lecturer narrows the words, the months and the CSV (PEER-73)', () => {
  const usage = {
    words: 8_000,
    byLecturer: [{ uid: 'k', name: 'Karma', words: 5_000 }, { uid: 'p', name: 'Pema', words: 3_000 }],
    byCourse: [{ id: 'm1', name: 'CTE412', words: 8_000 }],
    byMonth: [{ month: '2026-10', words: 3_000, byLecturer: { k: 3_000 } }, { month: '2026-11', words: 5_000, byLecturer: { k: 2_000, p: 3_000 } }],
  };
  assert.deepEqual(usageView(usage).months, [{ month: '2026-10', words: 3_000 }, { month: '2026-11', words: 5_000 }]);
  const pema = usageView(usage, 'p');
  assert.deepEqual([pema.words, pema.people.length, pema.months[0].words, pema.months[1].words], [3_000, 1, 0, 3_000]);
  assert.deepEqual(pema.courses, usage.byCourse, 'modules are for the whole institution');
  assert.deepEqual([usageView(usage, 'gone').words, usageView(null).words], [0, 0]);
  assert.deepEqual(usageCsvRows(usage).length, 3);
  assert.deepEqual(usageCsvRows(usage, 'p'), [{ month: '2026-11', lecturer: 'Pema', words: 3_000 }]);
  // A month the server sent without the split (older data) is simply empty for one lecturer.
  assert.deepEqual(usageView({ byMonth: [{ month: '2026-09', words: 10 }] }, 'p').months, [{ month: '2026-09', words: 0 }]);
});
