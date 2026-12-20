// The filters on the super admin's Reports and the college admin's Usage (PEER-51). Pure, for
// node --test. Every number, chart, list and CSV on those screens is worked out from what these
// functions return, so they can't disagree with the filters chosen.
import { isoDay, monthKey, monthsBetween, subscriptionState, toMillis } from '../utils/billing.js';
import { dayRange } from './adminLogic.js';

// ── super admin: invoices (PEER-73) ──────────────────────────────────────────────────────

export const PERIODS = [
  { id: 'month', label: 'This month' },
  { id: '3m', label: 'Last 3 months' },
  { id: '6m', label: 'Last 6 months' },
  { id: '12m', label: 'Last 12 months' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Choose dates' },
];
export const NO_REPORT_FILTERS = { period: '6m', from: '', to: '', college: 'all', plan: 'all', kind: 'all' };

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

/** The day an invoice counts on: a paid one on the day the money arrived, the others when issued. */
export function invoiceDay(invoice) {
  const paidOn = invoice?.status === 'paid' && invoice.payment?.paidOn;
  if (paidOn && /^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return Date.parse(`${paidOn}T00:00:00Z`);
  return toMillis(invoice?.issuedAt);
}

/** Money an invoice brought in: what was recorded as received, else its total. */
export const receivedNu = (i) => Number(i.payment?.amountNu ?? i.totalNu) || 0;
const planKey = (i) => i.planId || i.planName || 'none';

/** What can be picked: institutions and plans that have an invoice or a subscription. */
export function reportChoices(invoices = [], subs = []) {
  const [colleges, plans] = [new Map(), new Map()];
  const add = (map, id, name) => id && !map.has(id) && map.set(id, name || id);
  // The newest invoice comes first, so a renamed institution shows its latest name.
  for (const i of invoices) {
    add(colleges, i.collegeId, i.collegeName);
    if (i.planName) add(plans, planKey(i), i.planName);
  }
  for (const s of subs) {
    add(colleges, s.collegeId, s.collegeName);
    if (s.plan?.name) add(plans, s.plan.id || s.plan.name, s.plan.name);
  }
  const list = (map) => [...map].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name));
  return { colleges: list(colleges), plans: list(plans) };
}

const sumOf = (list, amount) => list.reduce((sum, i) => sum + amount(i), 0);

/** Money received per month, or per year when the period is longer than 12 months. */
function moneyOverTime(paid, { start, end }, now) {
  const days = paid.map(invoiceDay).filter((ms) => ms != null);
  const first = start ?? (days.length ? Math.min(...days) : now);
  // Future months have no payments, so a period that ends later stops at this month.
  const last = Math.max(first, Math.min(end == null ? now : end - 1, now));
  const months = monthsBetween(monthKey(first), monthKey(last));
  const unit = months.length > 12 ? 'year' : 'month';
  const keyOf = (month) => (unit === 'year' ? month.slice(0, 4) : month);
  const totals = new Map(months.map((m) => [keyOf(m), 0]));
  for (const i of paid) {
    const key = keyOf(monthKey(invoiceDay(i)));
    if (totals.has(key)) totals.set(key, totals.get(key) + receivedNu(i));
  }
  return { unit, rows: [...totals].map(([key, total]) => ({ key, total })) };
}

/**
 * Everything on the Reports screen for the filters chosen. Void invoices are listed but never
 * counted. Subscriptions are what runs today, so the period and the invoice kind don't apply to
 * them, and pilots (free tests, PEER-52) are not customers.
 */
export function invoiceReport({ invoices = [], subs = [], filters = NO_REPORT_FILTERS, now = Date.now() }) {
  const { college, plan, kind } = filters;
  const range = reportPeriod(filters, now);
  const rows = range.error
    ? []
    : invoices
        .filter((i) => {
          const at = invoiceDay(i);
          return (
            (college === 'all' || i.collegeId === college) &&
            (plan === 'all' || planKey(i) === plan) &&
            (kind === 'all' || i.kind === kind) &&
            (range.start == null || (at != null && at >= range.start)) &&
            (range.end == null || (at != null && at < range.end))
          );
        })
        .sort((x, y) => (invoiceDay(y) ?? 0) - (invoiceDay(x) ?? 0));
  const paid = rows.filter((i) => i.status === 'paid');
  const unpaid = rows.filter((i) => i.status === 'unpaid');
  const today = isoDay(now);
  const plans = new Map();
  for (const i of paid) {
    const id = planKey(i);
    const row = plans.get(id) || { id, name: i.planName || 'No plan', count: 0, total: 0 };
    plans.set(id, { ...row, count: row.count + 1, total: row.total + receivedNu(i) });
  }
  const states = subs
    .filter((s) => s.kind === 'semester' && s.source !== 'pilot')
    .filter((s) => (college === 'all' || s.collegeId === college) && (plan === 'all' || (s.plan?.id || s.plan?.name) === plan))
    .map((s) => subscriptionState(s, now).status);
  return {
    error: range.error,
    rows,
    paidCount: paid.length,
    paidTotal: sumOf(paid, receivedNu),
    unpaidCount: unpaid.length,
    unpaidTotal: sumOf(unpaid, (i) => Number(i.totalNu) || 0),
    overdueCount: unpaid.filter((i) => i.dueOn && i.dueOn < today).length,
    running: states.filter((st) => st === 'running' || st === 'ending').length,
    endingSoon: states.filter((st) => st === 'ending').length,
    overTime: moneyOverTime(paid, range, now),
    byPlan: [...plans.values()].sort((x, y) => y.total - x.total || x.name.localeCompare(y.name)),
  };
}

// ── college admin: AI-check words (PEER-73) ──────────────────────────────────────────────

/** The months a Usage choice covers: "3m", "6m", "12m", "year" or one month such as "2026-11". */
export function usageMonths(period, now = Date.now()) {
  if (/^\d{4}-\d{2}$/.test(period)) return { from: period, to: period };
  const to = monthKey(now);
  if (period === 'year') return { from: `${to.slice(0, 4)}-01`, to };
  return { from: monthKey(startOfMonth(now, { '3m': 2, '6m': 5, '12m': 11 }[period] ?? 0)), to };
}

/** The usage the server sent, for one lecturer (a uid) or everyone ('all'): words, by month, lecturer and module. */
export function usageView(usage, lecturer = 'all') {
  const everyone = usage?.byLecturer || [];
  const people = everyone.filter((l) => lecturer === 'all' || l.uid === lecturer);
  const months = (usage?.byMonth || []).map((m) => ({ month: m.month, words: lecturer === 'all' ? m.words || 0 : m.byLecturer?.[lecturer] || 0 }));
  return {
    people,
    // Words are counted per module for the whole institution only, so a lecturer can't narrow them.
    courses: usage?.byCourse || [],
    months,
    words: lecturer === 'all' ? usage?.words ?? 0 : people[0]?.words ?? 0,
  };
}

export const USAGE_CSV_COLUMNS = [
  { key: 'month', label: 'Month' },
  { key: 'lecturer', label: 'Lecturer' },
  { key: 'words', label: 'AI-check words' },
];

/** One row per month and lecturer with words, for the CSV. */
export function usageCsvRows(usage, lecturer = 'all') {
  const { people } = usageView(usage, lecturer);
  return (usage?.byMonth || []).flatMap((m) =>
    people.filter((l) => m.byLecturer?.[l.uid]).map((l) => ({ month: m.month, lecturer: l.name, words: m.byLecturer[l.uid] }))
  );
}
