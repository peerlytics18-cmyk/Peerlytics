// What the admin screens compute from Firestore data and forms. Pure, for node --test.
import {
  MAX_GRACE_DAYS,
  REFERENCE_PATTERN,
  limitLevel,
  monthKey,
  normalizeDomain,
  subscriptionState,
  toMillis,
} from '../utils/billing.js';

// ── payments ─────────────────────────────────────────────────────────────────────────────

export const PAYMENT_TABS = ['pending', 'approved', 'rejected'];

export function paymentCounts(payments = []) {
  const counts = { pending: 0, approved: 0, rejected: 0 };
  for (const p of payments) if (p.status in counts) counts[p.status] += 1;
  return counts;
}

/** Payments in a tab matching a journal number or reference. Pending: oldest first. */
export function paymentRows(payments = [], tab = 'pending', search = '') {
  const q = search.trim().toUpperCase();
  const rows = payments.filter(
    (p) => p.status === tab && (!q || String(p.journalNo || '').toUpperCase().includes(q) || String(p.reference || '').toUpperCase().includes(q))
  );
  const at = (p) => toMillis(p.submittedAt) ?? 0;
  return rows.sort((a, b) => (tab === 'pending' ? at(a) - at(b) : at(b) - at(a)));
}

// ── subscriptions ────────────────────────────────────────────────────────────────────────

export const SUBSCRIPTION_FILTERS = ['all', 'active', 'ending', 'grace', 'expired', 'revoked'];

export const STATUS_PILL = {
  active: { tone: 'ok', label: 'Active' },
  ending: { tone: 'warn', label: 'Ends soon' },
  grace: { tone: 'warn', label: 'Grace period' },
  expired: { tone: 'mute', label: 'Expired' },
  revoked: { tone: 'bad', label: 'Revoked' },
  none: { tone: 'mute', label: 'No plan' },
};

export function subscriptionRows(subs = [], { graceDays = 0, now = Date.now(), filter = 'all' } = {}) {
  return subs
    .map((s) => ({ ...s, state: subscriptionState(s, { graceDays, now }) }))
    .filter((s) => filter === 'all' || s.state.status === filter)
    .sort((a, b) => String(a.collegeName || '').localeCompare(String(b.collegeName || '')));
}

// ── reports ──────────────────────────────────────────────────────────────────────────────

/** `totals` comes from getPaymentTotals (firestoreService): Firestore does the adding up. */
export function reportStats({ totals, subs = [], graceDays = 0, now = Date.now() }) {
  const states = subs.map((s) => subscriptionState(s, { graceDays, now }).status);
  const { months } = totals;
  return {
    months,
    revenueThisMonth: months[months.length - 1].total,
    thisMonth: monthKey(now),
    active: states.filter((s) => s === 'active' || s === 'ending').length,
    endingSoon: states.filter((s) => s === 'ending').length,
    pendingCount: totals.pendingCount,
    pendingTotal: totals.pendingTotal,
  };
}

export const PAYMENT_CSV_COLUMNS = [
  { key: 'submitted', label: 'Sent' },
  { key: 'college', label: 'Institution' },
  { key: 'payer', label: 'Payer' },
  { key: 'plan', label: 'Plan' },
  { key: 'amount', label: 'Amount (Nu.)' },
  { key: 'journalNo', label: 'Journal no.' },
  { key: 'reference', label: 'Reference' },
  { key: 'method', label: 'Method' },
  { key: 'paidOn', label: 'Paid on' },
  { key: 'status', label: 'Status' },
  { key: 'reviewedBy', label: 'Checked by' },
  { key: 'reason', label: 'Reason' },
];

const isoDay = (ms) => (ms == null ? '' : new Date(ms).toISOString().slice(0, 10));

export function paymentCsvRows(payments = []) {
  return payments.map((p) => ({
    submitted: isoDay(toMillis(p.submittedAt)),
    college: p.collegeName || '',
    payer: p.payerName || p.payerEmail || '',
    plan: p.plan?.name || '',
    amount: p.amount ?? '',
    journalNo: p.journalNo || '',
    reference: p.reference || '',
    method: p.method || '',
    paidOn: p.paidOn || '',
    status: p.status || '',
    reviewedBy: p.reviewerName || '',
    reason: p.reason || '',
  }));
}

// ── forms ────────────────────────────────────────────────────────────────────────────────

const wholeNumber = (v, min, max) => {
  const n = Number(v);
  return String(v).trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
};

/** { field: message } for the plan form; {} when it can be saved. */
export function planFormErrors(f) {
  const e = {};
  if (String(f.name || '').trim().length < 2) e.name = 'Give the plan a name.';
  if (!wholeNumber(f.price, 0, 10_000_000)) e.price = 'Use a whole number of ngultrum, 0 or more.';
  if (!wholeNumber(f.days, 1, 1000)) e.days = 'Use 1 to 1000 days.';
  if (!wholeNumber(f.seats, 1, 10_000)) e.seats = 'Use 1 or more seats.';
  if (!wholeNumber(f.students, 1, 1_000_000)) e.students = 'Use 1 or more students.';
  if (!wholeNumber(f.aiPerMonth, 0, 10_000_000)) e.aiPerMonth = 'Use a whole number, 0 or more.';
  return e;
}

export const planPayload = (f) => ({
  name: String(f.name).trim(),
  price: Number(f.price),
  days: Number(f.days),
  seats: Number(f.seats),
  students: Number(f.students),
  aiPerMonth: Number(f.aiPerMonth),
  hidden: Boolean(f.hidden),
});

export function settingsFormErrors(f) {
  const e = {};
  if (String(f.accountName || '').trim().length < 2) e.accountName = 'Enter the account name.';
  if (!/^[0-9 -]{6,30}$/.test(String(f.accountNumber || '').trim())) e.accountNumber = 'Use digits, spaces or hyphens.';
  if (String(f.bank || '').trim().length < 2) e.bank = 'Enter the bank.';
  if (String(f.verificationMessage || '').trim().length < 3) e.verificationMessage = 'Tell payers how long checking takes.';
  if (!wholeNumber(f.graceDays, 0, MAX_GRACE_DAYS)) e.graceDays = `Use 0 to ${MAX_GRACE_DAYS} days.`;
  if (!wholeNumber(f.checkPrice, 1, 100_000)) e.checkPrice = 'Use a whole number of ngultrum, 1 or more.';
  if (String(f.refundPolicy || '').trim().length < 3) e.refundPolicy = 'Enter the refund policy.';
  return e;
}

export function collegeFormErrors(f) {
  const e = {};
  if (String(f.name || '').trim().length < 2) e.name = 'Enter the name.';
  // Optional: many schools have no domain of their own.
  if (String(f.emailDomain || '').trim() && !normalizeDomain(f.emailDomain)) e.emailDomain = 'Use a domain such as college.edu.bt, or leave it empty.';
  return e;
}

export const reasonError = (reason) => (String(reason || '').trim().length < 3 ? 'Give a reason (at least 3 characters).' : '');

/** Roles that belong to a college: the backend refuses them without one (PEER-35). */
export const ROLES_WITH_COLLEGE = new Set(['lecturer', 'collegeAdmin']);

/** Errors for the super admin's role change: a real change, a college where the role needs one, a reason. */
export function roleChangeErrors({ row, role, collegeId, reason }) {
  const e = {};
  const needsCollege = ROLES_WITH_COLLEGE.has(role);
  if (role === row.role && (!needsCollege || collegeId === (row.collegeId || ''))) e.role = 'Choose a different role or college.';
  if (needsCollege && !collegeId) e.collegeId = 'Choose the college.';
  const r = reasonError(reason);
  if (r) e.reason = r;
  return e;
}

/** Error for a new account name, or '' when it can be saved. */
export function accountNameError(name, current) {
  const value = String(name || '').trim();
  if (!value) return 'Enter a name.';
  if (value.length > 100) return 'Use 100 characters or fewer.';
  if (value === current) return 'Enter a different name.';
  return '';
}

/** Errors for deleting an account: a reason, and the person's email typed back exactly (any case). */
export function deleteAccountErrors({ reason, confirm, email }) {
  const e = {};
  const r = reasonError(reason);
  if (r) e.reason = r;
  const typed = String(confirm || '').trim().toLowerCase();
  if (!email || typed !== String(email).toLowerCase()) e.confirm = 'Type their email address exactly.';
  return e;
}

/** Errors for the payment details step. `today` is "YYYY-MM-DD". */
export function paymentFormErrors(f, plan, today) {
  const e = {};
  if (!/^[A-Z0-9-]{6,30}$/.test(String(f.journalNo || '').trim().toUpperCase())) e.journalNo = 'Enter the journal number from the mBoB success screen.';
  if (!plan || Number(f.amount) !== plan.price) e.amount = plan ? `Enter ${plan.price}, the price of this plan.` : 'Choose a plan first.';
  if (!f.method) e.method = 'Choose how you paid.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.paidOn || ''))) e.paidOn = 'Enter the date you paid.';
  else if (f.paidOn > today) e.paidOn = 'The date cannot be in the future.';
  if (!REFERENCE_PATTERN.test(String(f.reference || ''))) e.reference = 'The reference is missing. Go back a step.';
  if (!f.confirmed) e.confirmed = 'Confirm that the details are correct.';
  return e;
}

// ── college admin ────────────────────────────────────────────────────────────────────────

/** The "Needs attention" items on the college overview. */
export function needsAttention({ state, withoutSeat = [], pendingPayment = null, seatsFree = 0, usage = null }) {
  const items = [];
  if (pendingPayment) {
    items.push({ tone: 'info', title: 'A payment is being checked.', text: `Journal ${pendingPayment.journalNo} · Nu. ${Number(pendingPayment.amount).toLocaleString('en-IN')}`, go: 'ca-plan' });
  }
  if (state.status === 'none') items.push({ tone: 'warn', title: 'You have no plan yet.', text: 'Choose a plan and pay to give lecturers seats.', go: 'ca-renew', action: 'Choose a plan' });
  if (state.status === 'ending') items.push({ tone: state.daysLeft <= 3 ? 'bad' : 'warn', title: `Your plan ends in ${state.daysLeft} day${state.daysLeft === 1 ? '' : 's'}.`, text: 'Renew it so lecturers keep their seats.', go: 'ca-renew', action: 'Renew' });
  if (state.status === 'grace') items.push({ tone: 'bad', title: 'Your plan has ended.', text: 'You are in the grace period. Renew it now.', go: 'ca-renew', action: 'Renew' });
  if (state.status === 'expired' || state.status === 'revoked') items.push({ tone: 'bad', title: state.status === 'revoked' ? 'Your plan was revoked.' : 'Your plan has expired.', text: 'Lecturers have no seats until it is renewed.', go: 'ca-renew', action: 'Renew' });
  // Without a plan the plan item above says what to do; seats can't be given yet.
  if (!['active', 'ending', 'grace'].includes(state.status)) return items;
  const checks = limitLevel(usage?.checks, usage?.limit);
  const places = limitLevel(usage?.students, usage?.studentLimit);
  if (checks === 'full') items.push({ tone: 'bad', title: 'All AI checks for this month are used.', text: 'Students can still submit, and lecturers grade by hand until the next plan month.', go: 'ca-usage', action: 'Usage' });
  if (checks === 'near') items.push({ tone: 'warn', title: `${usage.checks} of ${usage.limit} AI checks are used this month.`, text: 'When they run out, work is handed in without an AI check.', go: 'ca-usage', action: 'Usage' });
  if (places === 'full') items.push({ tone: 'bad', title: 'All student places are used.', text: 'New students cannot join assignments. Choose a bigger plan.', go: 'ca-plan', action: 'Plan' });
  if (places === 'near') items.push({ tone: 'warn', title: `${usage.students} of ${usage.studentLimit} student places are used.`, text: 'When they run out, new students cannot join assignments.', go: 'ca-plan', action: 'Plan' });
  for (const l of withoutSeat.slice(0, 3)) {
    items.push({ tone: 'warn', title: `${l.name} has no seat.`, text: seatsFree > 0 ? 'Give them a seat on the Lecturers page.' : 'All seats are in use.', go: 'ca-lecturers', action: 'Assign seat' });
  }
  if (withoutSeat.length > 3) items.push({ tone: 'warn', title: `${withoutSeat.length - 3} more lecturers have no seat.`, go: 'ca-lecturers', action: 'Lecturers' });
  return items;
}

/** Who a user is on the Users screen: name and college name. */
export function userRows(users = [], colleges = [], search = '') {
  const names = new Map(colleges.map((c) => [c.id, c.name]));
  const q = search.trim().toLowerCase();
  return users
    .map((u) => ({
      uid: u.uid || u.id,
      name: u.name || u.email || 'Unnamed',
      email: u.email || '',
      role: u.role === 'admin' ? 'superAdmin' : u.role || null,
      collegeId: u.collegeId || null,
      college: u.collegeId ? names.get(u.collegeId) || 'Unknown college' : '—',
      suspended: Boolean(u.suspended),
    }))
    .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
}
