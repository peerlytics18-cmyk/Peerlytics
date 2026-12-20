// What the admin screens compute from Firestore data and forms. Pure, for node --test.
import {
  MAX_GRACE_DAYS,
  MAX_PAYMENT_APPS,
  PAYMENT_APP_MAX,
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

/** How long a payment has waited, in words: "just now", "25 min", "3 h", "2 days". */
export function waitingFor(sentAt, now = Date.now()) {
  const at = toMillis(sentAt);
  if (at == null) return '';
  const min = Math.max(0, Math.floor((now - at) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 day' : `${d} days`;
}

/** What the super admin compares with the bank statement (PEER-36). */
export function paymentCheck(p) {
  const expected = Number(p?.plan?.price);
  return {
    amount: Number(p?.amount) || 0,
    expected: Number.isFinite(expected) ? expected : null,
    amountMatches: Number.isFinite(expected) && Number(p?.amount) === expected,
  };
}

/** The banner at the top of the college admin's home: how long the plan has left (PEER-36). */
export function planHeadline(state, planName = '') {
  const days = state?.daysLeft;
  const named = planName ? `${planName}: ` : '';
  switch (state?.status) {
    case 'active':
      return { tone: 'ok', title: `${named}${days} days left`, text: 'Your lecturers can use Peerlytics with their seats.', action: 'See plan' };
    case 'ending':
      return { tone: 'warn', title: `${named}${days === 1 ? '1 day' : `${days} days`} left`, text: 'Renew now so lecturers keep their seats without a break.', action: 'Renew' };
    case 'grace':
      return { tone: 'warn', title: 'Your plan has ended: grace period', text: 'Seats still work for a few days. Renew to keep them.', action: 'Renew' };
    case 'expired':
      return { tone: 'bad', title: 'Your plan has ended', text: 'Lecturers can no longer use their seats. Choose a plan to start again.', action: 'Choose a plan' };
    case 'revoked':
      return { tone: 'bad', title: 'Your plan was stopped', text: 'Contact Peerlytics support, or choose a new plan.', action: 'Choose a plan' };
    default:
      return { tone: 'info', title: 'No plan yet', text: 'Choose a plan to give your lecturers seats and AI checks.', action: 'Choose a plan' };
  }
}

/**
 * What the super admin's home shows (PEER-36): payments and requests waiting (oldest first), plans
 * ending within 14 days or in grace, and the list of things to do, each with the screen it opens.
 */
export const SOON_DAYS = 14;
export function superHome({ pending = [], requests = [], subs = [], graceDays = 0, now = Date.now() }) {
  const at = (x) => toMillis(x.submittedAt ?? x.createdAt ?? x.requestedAt) ?? now;
  const oldestFirst = (list) => [...list].sort((a, b) => at(a) - at(b));
  const payments = oldestFirst(pending);
  const reqs = oldestFirst(requests);
  const plans = subs
    .map((s) => ({ ...s, state: subscriptionState(s, { graceDays, now }) }))
    .filter((s) => s.state.status === 'grace' || ((s.state.status === 'active' || s.state.status === 'ending') && s.state.daysLeft <= SOON_DAYS))
    .sort((a, b) => a.state.daysLeft - b.state.daysLeft);
  const todo = [];
  if (payments.length) todo.push({ tone: 'warn', title: `${payments.length} payment${payments.length === 1 ? '' : 's'} to check`, text: `The oldest has waited ${waitingFor(at(payments[0]), now)}.`, go: 'sa-queue', action: 'Check payments' });
  if (reqs.length) todo.push({ tone: 'warn', title: `${reqs.length} institution request${reqs.length === 1 ? '' : 's'}`, text: `The oldest has waited ${waitingFor(at(reqs[0]), now)}.`, go: 'sa-colleges', action: 'Review' });
  const grace = plans.filter((s) => s.state.status === 'grace').length;
  if (grace) todo.push({ tone: 'bad', title: `${grace} plan${grace === 1 ? '' : 's'} in grace`, text: 'Their seats stop when the grace days run out.', go: 'sa-subs', action: 'Open subscriptions' });
  const soon = plans.length - grace;
  if (soon) todo.push({ tone: 'info', title: `${soon} ${soon === 1 ? 'plan ends' : 'plans end'} within ${SOON_DAYS} days`, text: 'They may send a renewal payment soon.', go: 'sa-subs', action: 'Open subscriptions' });
  return { payments, requests: reqs, plans, todo };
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

/** Only the digits of an account number: "200 123-456" and "200123456" are the same account. */
export const accountDigits = (value) => String(value || '').replace(/\D/g, '');

/** True when the form's account number is a different account from the saved one (or none is saved). */
export const accountNumberChanged = (form, saved) => accountDigits(form.accountNumber) !== accountDigits(saved?.accountNumber);

/** Errors for the list of payment apps, or '' when it can be saved. */
export function paymentAppsError(list = []) {
  const apps = list.map((a) => String(a || '').trim());
  if (apps.length === 0) return 'Keep at least one app.';
  if (apps.length > MAX_PAYMENT_APPS) return `Use at most ${MAX_PAYMENT_APPS} apps.`;
  if (apps.some((a) => a.length < 2)) return 'Each app needs a name.';
  if (apps.some((a) => a.length > PAYMENT_APP_MAX)) return `Keep each name to ${PAYMENT_APP_MAX} characters.`;
  if (new Set(apps.map((a) => a.toLowerCase())).size !== apps.length) return 'Each app can be listed once.';
  return '';
}

/**
 * Errors for Payment settings. `saved` is what is stored now: a changed account number must be
 * typed twice, because a typo sends real money to the wrong account (PEER-36).
 */
export function settingsFormErrors(f, saved = null) {
  const e = {};
  if (String(f.accountName || '').trim().length < 2) e.accountName = 'Enter the account name.';
  if (!/^[0-9 -]{6,30}$/.test(String(f.accountNumber || '').trim())) e.accountNumber = 'Use digits, spaces or hyphens.';
  if (String(f.bank || '').trim().length < 2) e.bank = 'Enter the bank.';
  if (String(f.verificationMessage || '').trim().length < 3) e.verificationMessage = 'Tell payers how long checking takes.';
  if (!wholeNumber(f.graceDays, 0, MAX_GRACE_DAYS)) e.graceDays = `Use 0 to ${MAX_GRACE_DAYS} days.`;
  if (!wholeNumber(f.checkPrice, 1, 100_000)) e.checkPrice = 'Use a whole number of ngultrum, 1 or more.';
  if (String(f.refundPolicy || '').trim().length < 3) e.refundPolicy = 'Enter the refund policy.';
  if (!e.accountNumber && accountNumberChanged(f, saved) && accountDigits(f.accountNumberConfirm) !== accountDigits(f.accountNumber)) {
    e.accountNumberConfirm = 'Type the same account number again.';
  }
  if (f.paymentApps) {
    const appsErr = paymentAppsError(f.paymentApps);
    if (appsErr) e.paymentApps = appsErr;
  }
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
/**
 * PEER-41: the lecturers who can take over a leaving lecturer's classes and modules: active
 * lecturers of the same college, not the leaving one, by name.
 */
export function successorOptions(people, { uid, collegeId }) {
  return (people || [])
    .filter((p) => p.uid !== uid && (p.role === undefined || p.role === 'lecturer') && !p.suspended && (collegeId === undefined || p.collegeId === collegeId))
    .map((p) => ({ uid: p.uid, name: p.name || p.email || 'Lecturer', email: p.email || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** PEER-41: a hand-over is chosen when it is required. */
export const successorError = (required, successorId) => (required && !successorId ? 'Choose who takes over their classes and modules.' : '');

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

/**
 * PEER-72: why this plan can't be bought now, or null. A plan with fewer seats than lecturers
 * already have would leave some on seats nobody paid for; the server refuses it too (TOO_MANY_SEATS).
 */
export function planTooSmall(plan, seatsUsed) {
  const seats = Number(plan?.seats) || 0;
  if (!(seatsUsed > seats)) return null;
  const extra = seatsUsed - seats;
  return `${seatsUsed} lecturers have seats and this plan has ${seats}. Remove ${extra} ${extra === 1 ? 'seat' : 'seats'} on the Lecturers page first.`;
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
/**
 * Users for the super admin's table. `filters` (PEER-36): role ('all', a role, or 'none' for not
 * chosen yet), collegeId ('all', an id, or 'none') and status ('all', 'active', 'suspended').
 */
export function userRows(users = [], colleges = [], search = '', filters = {}) {
  const { role = 'all', collegeId = 'all', status = 'all' } = filters;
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
    .filter((u) => role === 'all' || (role === 'none' ? !u.role : u.role === role))
    .filter((u) => collegeId === 'all' || (collegeId === 'none' ? !u.collegeId : u.collegeId === collegeId))
    .filter((u) => status === 'all' || (status === 'suspended') === u.suspended)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const USER_ROLE_LABEL = { student: 'Student', lecturer: 'Lecturer', collegeAdmin: 'Institution admin', superAdmin: 'Super admin' };

export const USER_CSV_COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Role' },
  { key: 'college', label: 'Institution' },
  { key: 'status', label: 'Status' },
];

export const userCsvRows = (rows = []) =>
  rows.map((u) => ({
    name: u.name,
    email: u.email,
    role: u.role ? USER_ROLE_LABEL[u.role] || u.role : 'Not chosen',
    college: u.college === '—' ? '' : u.college,
    status: u.suspended ? 'Suspended' : 'Active',
  }));

// ── audit log (PEER-36) ──────────────────────────────────────────────────────────────────

/** The distinct actions and people in the loaded entries, sorted, for the filter menus. */
export function auditChoices(entries = []) {
  const actions = new Set();
  const people = new Set();
  for (const e of entries) {
    if (e.action) actions.add(e.action);
    people.add(e.actorName || e.actorUid || 'system');
  }
  const sort = (set) => [...set].sort((a, b) => a.localeCompare(b));
  return { actions: sort(actions), people: sort(people) };
}

/** Entries matching the search, action and person filters (the date range is applied by the query). */
export function auditRows(entries = [], { search = '', action = 'all', person = 'all' } = {}) {
  const q = search.trim().toLowerCase();
  return entries.filter(
    (e) =>
      (action === 'all' || e.action === action) &&
      (person === 'all' || (e.actorName || e.actorUid || 'system') === person) &&
      (!q || [e.action, e.actorName, e.target, e.reason].some((v) => String(v || '').toLowerCase().includes(q)))
  );
}

/** Start and end (exclusive) in ms for "YYYY-MM-DD" day inputs, in UTC; null when empty or invalid. */
export function dayRange(from, to) {
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? Date.parse(`${v}T00:00:00Z`) : null);
  const start = day(from);
  const endDay = day(to);
  const end = endDay == null ? null : endDay + 86_400_000;
  if (start != null && end != null && start >= end) return { start: null, end: null, error: 'The start date is after the end date.' };
  return { start, end, error: '' };
}

export const AUDIT_CSV_COLUMNS = [
  { key: 'at', label: 'When (UTC)' },
  { key: 'action', label: 'Action' },
  { key: 'target', label: 'About' },
  { key: 'actor', label: 'By' },
  { key: 'reason', label: 'Reason' },
];

export const auditCsvRows = (entries = []) =>
  entries.map((e) => {
    const at = toMillis(e.at);
    return {
      at: at == null ? '' : new Date(at).toISOString().replace('T', ' ').slice(0, 16),
      action: e.action || '',
      target: e.target || '',
      actor: e.actorName || e.actorUid || 'system',
      reason: e.reason || '',
    };
  });

// ── pilot testing (PEER-52) ──────────────────────────────────────────────────────────────

export const NEW_PILOT = { name: '', type: 'college', email: '', days: '30', seats: '10', students: '100', aiPerMonth: '100' };
const PILOT_LIMITS = { days: [1, 365], seats: [1, 500], students: [1, 10_000], aiPerMonth: [0, 10_000] };

export function pilotFormErrors(f) {
  const errors = {};
  if (f.name.trim().length < 2) errors.name = 'Enter the institution’s name.';
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(f.email.trim())) errors.email = 'Enter their email address.';
  for (const [key, [min, max]] of Object.entries(PILOT_LIMITS)) {
    if (!wholeNumber(f[key], min, max)) errors[key] = `Use a whole number from ${min} to ${max}.`;
  }
  return errors;
}

export const pilotPayload = (f) => ({
  name: f.name.trim(),
  type: f.type,
  email: f.email.trim().toLowerCase(),
  ...Object.fromEntries(Object.keys(PILOT_LIMITS).map((key) => [key, Number(f[key])])),
});

/** The payments "Delete test payments" would take: every approved or rejected one. */
export function answeredPayments(payments = []) {
  const approved = payments.filter((p) => p.status === 'approved');
  return {
    count: approved.length + payments.filter((p) => p.status === 'rejected').length,
    approved: approved.length,
    total: approved.reduce((sum, p) => sum + (Number(p.amount) || 0), 0),
  };
}
