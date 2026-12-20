// Billing rules shared by the website (admin screens) and the backend (billing routes), so what a
// screen shows is what the server stores. No Firebase imports: the backend loads this file and
// node --test runs it directly.
//
// PEER-73: an institution buys a subscription for a semester: a number of student seats, each with
// a number of AI-check words. The words of all seats make one pool the whole institution shares.
// Every bill is an invoice; a super admin records the bank transfer that pays it, and only then
// does it count (a subscription becomes active, a top-up adds words, more seats add seats).

export const DAY_MS = 24 * 60 * 60 * 1000;
export const ENDING_SOON_DAYS = 7;
export const LIMIT_WARNING = 0.8; // warn when this share of a pool is used
// Free accounts: this many workspaces of their own, with this many students in each.
export const FREE_WORKSPACES = 2;
export const FREE_PEOPLE = 5;
// Students in a workspace made by a lecturer at an institution with a running subscription.
export const PAID_PEOPLE = 10;
// An assignment: this many groups at most, and this many students in each at most.
export const MAX_GROUPS = 60;
export const MAX_GROUP_SIZE = 10;
// Words are sold and topped up by the thousand.
export const WORDS_UNIT = 1_000;
export const INSTITUTION_TYPES = ['college', 'university', 'school'];
export const SUBSCRIPTION_STATUSES = ['pending', 'active', 'expired', 'suspended', 'cancelled'];
export const INVOICE_KINDS = ['subscription', 'topup', 'seats'];
// A bank reference or journal number, as the bank app shows it.
export const BANK_REF_PATTERN = /^[A-Z0-9-]{4,40}$/;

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

/** 'full' at a plan's limit, 'near' from 80% of it, otherwise null. */
export function limitLevel(used, limit) {
  if (!(limit > 0)) return null;
  if (used >= limit) return 'full';
  return used >= limit * LIMIT_WARNING ? 'near' : null;
}

/** How many words are in a text: runs of characters between spaces. */
export function countWords(text) {
  return String(text ?? '').match(/\S+/g)?.length || 0;
}

/** Words rounded up to the next thousand: 1 -> 1,000; 3,000 -> 3,000; 3,001 -> 4,000. */
export function roundUpThousands(words) {
  const n = Math.max(0, Math.ceil(Number(words) || 0));
  return Math.ceil(n / WORDS_UNIT) * WORDS_UNIT;
}

/** "2026-12-20" for a time, in UTC. */
export const isoDay = (value) => new Date(toMillis(value)).toISOString().slice(0, 10);

/** The start of a day ("2026-12-20") and the end of another, in UTC, as a semester's dates. */
export function semesterBounds(startOn, endOn) {
  const startsAt = Date.parse(`${startOn}T00:00:00Z`);
  const endsAt = Date.parse(`${endOn}T00:00:00Z`) + DAY_MS; // the end day is included
  return { startsAt, endsAt };
}

/** What a subscription for this plan and number of seats costs, and the words it brings. */
export function subscriptionQuote(plan, seats) {
  const n = Math.max(0, Math.floor(Number(seats) || 0));
  return {
    seats: n,
    amountNu: n * (Number(plan?.pricePerStudent) || 0),
    words: n * (Number(plan?.wordsPerStudent) || 0),
  };
}

/** Extra words for a subscription: rounded up to the thousand, at its plan's price per thousand. */
export function topUpQuote(plan, words) {
  const rounded = roundUpThousands(words);
  return { words: rounded, amountNu: (rounded / WORDS_UNIT) * (Number(plan?.extraPer1000) || 0) };
}

/** An invoice number such as PL-2026-0007, from the year and its count in that year. */
export function invoiceNumber(year, n) {
  return `PL-${year}-${String(n).padStart(4, '0')}`;
}

/**
 * Where a subscription stands now:
 *   pending (not paid yet), scheduled (paid, starts later), running, ending (within a week),
 *   expired, suspended, cancelled or none. daysLeft counts whole days to the end.
 * An active one past its end date is expired even before the hourly job writes it down.
 */
export function subscriptionState(sub, now = Date.now()) {
  if (!sub) return { status: 'none', daysLeft: null };
  if (['pending', 'suspended', 'cancelled', 'expired'].includes(sub.status)) return { status: sub.status, daysLeft: null };
  if (sub.status !== 'active') return { status: 'none', daysLeft: null }; // only a paid (or pilot) subscription runs
  const start = toMillis(sub.startsAt);
  const end = toMillis(sub.endsAt);
  if (start == null || end == null) return { status: 'none', daysLeft: null };
  if (now >= end) return { status: 'expired', daysLeft: 0 };
  const daysLeft = Math.ceil((end - now) / DAY_MS);
  if (now < start) return { status: 'scheduled', daysLeft };
  return { status: daysLeft <= ENDING_SOON_DAYS ? 'ending' : 'running', daysLeft };
}

/** True while AI checks and new assignments are allowed under it. */
export const isRunning = (sub, now = Date.now()) => ['running', 'ending'].includes(subscriptionState(sub, now).status);

/** The running subscription among an institution's, or null. */
export function runningOf(subs, now = Date.now()) {
  return (subs || []).find((s) => isRunning(s, now)) || null;
}

/** A pool's words: total, used, reserved (being checked now), left, and the share used (0..1). */
export function poolOf(sub) {
  const total = Math.max(0, Number(sub?.wordsTotal) || 0);
  const used = Math.max(0, Number(sub?.wordsUsed) || 0);
  const reserved = Math.max(0, Number(sub?.wordsReserved) || 0);
  return { total, used, reserved, left: Math.max(0, total - used - reserved), share: total ? Math.min(1, used / total) : 0 };
}

/** Do two subscriptions' dates overlap? */
export const overlaps = (a, b) => toMillis(a.startsAt) < toMillis(b.endsAt) && toMillis(b.startsAt) < toMillis(a.endsAt);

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
