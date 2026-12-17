// The filters on the super admin's Reports and the college admin's Usage (PEER-51). Pure, for
// node --test. Every number, chart, list and CSV on those screens is worked out from what these
// functions return, so they can't disagree with the filters chosen.
import { monthKey, monthsBetween, subscriptionState, toMillis } from '../utils/billing.js';
import { dayRange } from './adminLogic.js';

// ── super admin: payments ────────────────────────────────────────────────────────────────

export const PERIODS = [
  { id: 'month', label: 'This month' },
  { id: '3m', label: 'Last 3 months' },
  { id: '6m', label: 'Last 6 months' },
  { id: '12m', label: 'Last 12 months' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Choose dates' },
];
export const NO_REPORT_FILTERS = { period: '6m', from: '', to: '', college: 'all', plan: 'all', method: 'all' };
/** A student's payment for one AI check belongs to no institution. */
export const STUDENT_CHECKS = 'student-checks';

const startOfMonth = (now, back) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1);
};

/** { start, end, error } in ms; null is open. "Last 3 months" is this month and the two before. */
export function reportPeriod({ period = '6m', from = '', to = '' } = {}, now = Date.now()) {
  const back = { month: 0, '3m': 2, '6m': 5, '12m': 11 }[period];
  if (back != null) return { start: startOfMonth(now, back), end: null, error: '' };
  if (period === 'year') return { start: Date.UTC(new Date(now).getUTCFullYear(), 0, 1), end: null, error: '' };
  if (period === 'custom') return dayRange(from, to);
  return { start: null, end: null, error: '' };
}

/** The day a payment counts on: approved ones when approved, the others when they were sent. */
export const paymentDay = (p) => (p.status === 'approved' && toMillis(p.reviewedAt)) || toMillis(p.submittedAt);

const collegeKey = (p) => p.collegeId || STUDENT_CHECKS;

/** What can be picked: institutions, plans and apps that have a payment or a subscription. */
export function reportChoices(payments = [], subs = []) {
  const [colleges, plans, methods] = [new Map(), new Map(), new Set()];
  const add = (map, id, name) => id && !map.has(id) && map.set(id, name || id);
  // The newest payment comes first, so a renamed institution or plan shows its latest name.
  for (const p of payments) {
    add(colleges, collegeKey(p), p.collegeId ? p.collegeName : 'Students (one AI check)');
    add(plans, p.plan?.id, p.plan?.name);
    if (p.method) methods.add(p.method);
  }
  for (const s of subs) {
    add(colleges, s.collegeId || s.id, s.collegeName);
    add(plans, s.planId, s.planName);
  }
  const list = (map) => [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  return { colleges: list(colleges), plans: list(plans), methods: [...methods].sort((a, b) => a.localeCompare(b)) };
}

const sumOf = (list) => list.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

/** Approved money per month, or per year when the period is longer than 12 months. */
function moneyOverTime(approved, { start, end }, now) {
  const days = approved.map(paymentDay).filter((ms) => ms != null);
  const first = start ?? (days.length ? Math.min(...days) : now);
  // Future months have no payments, so a period that ends later stops at this month.
  const last = Math.max(first, Math.min(end == null ? now : end - 1, now));
  const months = monthsBetween(monthKey(first), monthKey(last));
  const unit = months.length > 12 ? 'year' : 'month';
  const keyOf = (month) => (unit === 'year' ? month.slice(0, 4) : month);
  const totals = new Map(months.map((m) => [keyOf(m), 0]));
  for (const p of approved) {
    const key = keyOf(monthKey(paymentDay(p)));
    if (totals.has(key)) totals.set(key, totals.get(key) + (Number(p.amount) || 0));
  }
  return { unit, rows: [...totals].map(([key, total]) => ({ key, total })) };
}

/**
 * Everything on the Reports screen for the filters chosen. Subscriptions are what runs today, so
 * the period and the payment app don't apply to them.
 */
export function paymentReport({ payments = [], subs = [], filters = NO_REPORT_FILTERS, graceDays = 0, now = Date.now() }) {
  const { college, plan, method } = filters;
  const range = reportPeriod(filters, now);
  const rows = range.error
    ? []
    : payments
        .filter((p) => {
          const at = paymentDay(p);
          return (
            (college === 'all' || collegeKey(p) === college) &&
            (plan === 'all' || p.plan?.id === plan) &&
            (method === 'all' || p.method === method) &&
            (range.start == null || (at != null && at >= range.start)) &&
            (range.end == null || (at != null && at < range.end))
          );
        })
        .sort((a, b) => (paymentDay(b) ?? 0) - (paymentDay(a) ?? 0));
  const withStatus = (status) => rows.filter((p) => p.status === status);
  const [approved, pending] = [withStatus('approved'), withStatus('pending')];
  const plans = new Map();
  for (const p of approved) {
    const id = p.plan?.id || 'none';
    const row = plans.get(id) || { id, name: p.plan?.name || 'No plan', count: 0, total: 0 };
    plans.set(id, { ...row, count: row.count + 1, total: row.total + (Number(p.amount) || 0) });
  }
  const states = subs
    .filter((s) => s.source !== 'pilot') // free tests are not customers (PEER-52)
    .filter((s) => (college === 'all' || (s.collegeId || s.id) === college) && (plan === 'all' || s.planId === plan))
    .map((s) => subscriptionState(s, { graceDays, now }).status);
  return {
    error: range.error,
    rows,
    approvedCount: approved.length,
    approvedTotal: sumOf(approved),
    pendingCount: pending.length,
    pendingTotal: sumOf(pending),
    active: states.filter((s) => s === 'active' || s === 'ending').length,
    endingSoon: states.filter((s) => s === 'ending').length,
    overTime: moneyOverTime(approved, range, now),
    byPlan: [...plans.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}

// ── college admin: AI checks ─────────────────────────────────────────────────────────────

/** The months a Usage choice covers: "3m", "6m", "12m", "year" or one month such as "2026-11". */
export function usageMonths(period, now = Date.now()) {
  if (/^\d{4}-\d{2}$/.test(period)) return { from: period, to: period };
  const to = monthKey(now);
  if (period === 'year') return { from: `${to.slice(0, 4)}-01`, to };
  return { from: monthKey(startOfMonth(now, { '3m': 2, '6m': 5, '12m': 11 }[period] ?? 0)), to };
}

/** The usage the server sent, for one lecturer (a uid) or everyone ('all'). */
export function usageView(usage, lecturer = 'all') {
  const everyone = usage?.byLecturer || [];
  const people = everyone.filter((l) => lecturer === 'all' || l.uid === lecturer);
  const months = (usage?.byMonth || []).map((m) => ({ month: m.month, count: lecturer === 'all' ? m.checks : m.byLecturer[lecturer] || 0 }));
  return { people, months, checks: lecturer === 'all' ? usage?.checks ?? 0 : people[0]?.count ?? 0 };
}

export const USAGE_CSV_COLUMNS = [
  { key: 'month', label: 'Month' },
  { key: 'lecturer', label: 'Lecturer' },
  { key: 'checks', label: 'AI checks' },
];

/** One row per month and lecturer with checks, for the CSV. */
export function usageCsvRows(usage, lecturer = 'all') {
  const { people } = usageView(usage, lecturer);
  return (usage?.byMonth || []).flatMap((m) =>
    people.filter((l) => m.byLecturer[l.uid]).map((l) => ({ month: m.month, lecturer: l.name, checks: m.byLecturer[l.uid] }))
  );
}
