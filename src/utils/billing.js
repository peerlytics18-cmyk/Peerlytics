// Billing rules shared by the website (admin screens) and the backend (billing routes), so the
// period an approval preview shows is the period the server stores. No Firebase imports: the
// backend loads this file and node --test runs it directly.

export const DAY_MS = 24 * 60 * 60 * 1000;
export const ENDING_SOON_DAYS = 7;
export const PLAN_MONTH_DAYS = 30; // plans are sold by the month, and AI checks are counted by it
export const LIMIT_WARNING = 0.8; // warn when this share of a plan's limit is used
export const MAX_GRACE_DAYS = 30;
export const EXTEND_DAYS = 30;
// Free accounts: this many workspaces of their own, with this many students in each.
export const FREE_WORKSPACES = 2;
export const FREE_PEOPLE = 5;
// Students in a workspace made by a lecturer with a seat in a running plan.
export const PAID_PEOPLE = 10;
// An assignment: this many groups at most, and this many students in each at most.
export const MAX_GROUPS = 60;
export const MAX_GROUP_SIZE = 10;
// One AI check covers this many words; longer work uses more checks, because the services charge by length.
export const WORDS_PER_CHECK = 2_000;
// One AI check for one workspace, bought without a plan (backend/src/billing/singleChecks.js).
export const CHECK_PRICE = 100; // Nu., until Payment settings say otherwise
export const CHECK_MAX_WORDS = 10_000;
export const APPROVAL_TIME = 'about 30 minutes to 1 hour';
export const INSTITUTION_TYPES = ['college', 'university', 'school'];
export const REFERENCE_PATTERN = /^PL-[A-HJ-NP-Z2-9]{4}$/;
// The app a payment was made with. Every payment goes into the one account set in Payment settings.
// The default list; a super admin can change it in Payment settings (PEER-36, `paymentApps`).
export const PAYMENT_METHODS = ['mBoB (Bank of Bhutan)', 'mPAY (BNB)', 'TPay (T Bank)', 'Druk PNB mBanking', 'BDBL mBanking', 'DK Bank', 'Other'];
export const MAX_PAYMENT_APPS = 15;
export const PAYMENT_APP_MAX = 60;

/** The apps payers can choose: the list saved in Payment settings, or the default list. */
export function paymentAppsOf(settings) {
  const list = Array.isArray(settings?.paymentApps)
    ? settings.paymentApps.map((a) => String(a || '').trim()).filter(Boolean)
    : [];
  return list.length ? [...new Set(list)] : [...PAYMENT_METHODS];
}
export const REJECT_REASONS = [
  'Journal number not found in mBoB statement.',
  'Amount in statement does not match.',
  'Reference missing from remarks; please contact support.',
  'Duplicate of an earlier payment.',
];
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0 or 1

/** Milliseconds since the epoch from a Date, a number, an ISO string or a Firestore Timestamp. */
export function toMillis(value) {
  if (value == null) return null;
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * The period an approval or a grant starts. A subscription that is still running is extended
 * from its end, so no paid days are lost; otherwise the new period starts now.
 */
export function nextPeriod({ current = null, days, now = Date.now() }) {
  const end = current && current.status !== 'revoked' ? toMillis(current.endsAt) : null;
  const startsAt = end != null && end > now ? end : now;
  return { startsAt, endsAt: startsAt + days * DAY_MS, extendsCurrent: startsAt !== now };
}

/**
 * Where a subscription stands now: active, ending (within a week), grace (ended, still inside
 * the grace days), expired, revoked or none. daysLeft counts whole days to the end.
 */
export function subscriptionState(sub, { graceDays = 0, now = Date.now() } = {}) {
  if (!sub) return { status: 'none', daysLeft: null };
  if (sub.status === 'revoked') return { status: 'revoked', daysLeft: null };
  const end = toMillis(sub.endsAt);
  if (end == null) return { status: 'none', daysLeft: null };
  const daysLeft = Math.ceil((end - now) / DAY_MS);
  if (end > now) return { status: daysLeft <= ENDING_SOON_DAYS ? 'ending' : 'active', daysLeft };
  if (now < end + graceDays * DAY_MS) return { status: 'grace', daysLeft };
  return { status: 'expired', daysLeft };
}

/** "month" for a 30-day plan, "year" for 365 days, otherwise "90 days": what a price is for. */
export function planLength(days) {
  if (days === PLAN_MONTH_DAYS) return 'month';
  return days === 365 ? 'year' : `${days} days`;
}

/**
 * The plan month `now` is in, as { key, endsAt }. It is counted from the day the plan started and not by
 * the calendar, so a 30-day plan bought mid-month gets its AI checks once. Days left over at the
 * end, and grace days, belong to the last month.
 */
export function planMonth(sub, now = Date.now()) {
  const start = toMillis(sub.startsAt);
  const end = toMillis(sub.endsAt);
  const length = PLAN_MONTH_DAYS * DAY_MS;
  const last = Math.max(0, Math.floor((end - start) / length) - 1);
  const n = Math.min(last, Math.max(0, Math.floor((now - start) / length)));
  return { key: `${start}-${n}`, endsAt: n === last ? end : start + (n + 1) * length };
}

/** True while the college's lecturers are covered: active, ending soon or in grace. */
export function isCovered(state) {
  return ['active', 'ending', 'grace'].includes(state?.status);
}

/** 'full' at a plan's limit, 'near' from 80% of it, otherwise null. */
export function limitLevel(used, limit) {
  if (!(limit > 0)) return null;
  if (used >= limit) return 'full';
  return used >= limit * LIMIT_WARNING ? 'near' : null;
}

/** A payment reference such as PL-7KQD. `random` returns numbers in [0, 1). */
export function makeReference(random = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i += 1) code += REFERENCE_ALPHABET[Math.floor(random() * REFERENCE_ALPHABET.length)];
  return `PL-${code}`;
}

/** "2026-11" for a date, in UTC so the server and the website agree on the month. */
export function monthKey(value = Date.now()) {
  const d = new Date(toMillis(value));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** "cst.edu.bt" from " @CST.edu.bt ", or '' when it isn't a plausible domain. */
export function normalizeDomain(value) {
  const domain = String(value ?? '').trim().toLowerCase().replace(/^@/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : '';
}

export function emailDomain(email) {
  const at = String(email ?? '').lastIndexOf('@');
  return at < 0 ? '' : String(email).slice(at + 1).trim().toLowerCase();
}

/** True when the address is at the college's domain (not a lookalike such as evilcst.edu.bt). */
export function emailMatchesDomain(email, domain) {
  const want = normalizeDomain(domain);
  return Boolean(want) && emailDomain(email) === want;
}

/** The last `count` calendar months (UTC), oldest first, as [{ month, start, end }] in ms. */
export function lastMonths({ count = 6, now = Date.now() } = {}) {
  const d = new Date(toMillis(now));
  const startOf = (offset) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1);
  return Array.from({ length: count }, (_, i) => {
    const start = startOf(i - count + 1);
    return { month: monthKey(start), start, end: startOf(i - count + 2) };
  });
}

/** Every month from "2026-09" to "2026-11", both included; [] when they are the wrong way round. */
export function monthsBetween(from, to) {
  const index = (key) => {
    const [y, m] = key.split('-').map(Number);
    return y * 12 + m - 1;
  };
  const start = index(from);
  return Array.from({ length: Math.max(0, index(to) - start + 1) }, (_, i) => monthKey(Date.UTC(Math.floor((start + i) / 12), (start + i) % 12, 1)));
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  // A leading = + - @ would run as a formula in a spreadsheet; prefix it with an apostrophe.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV text from rows and [{ key, label }] columns, with a header row. */
export function toCsv(rows, columns) {
  const lines = [columns.map((c) => csvCell(c.label)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c.key])).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** "Nu. 25,000" */
export function formatNu(amount) {
  return `Nu. ${Number(amount || 0).toLocaleString('en-IN')}`;
}
