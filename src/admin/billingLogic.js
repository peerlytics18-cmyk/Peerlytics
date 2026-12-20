// PEER-73: what the admin screens compute for plans, semester subscriptions, word pools and
// invoices. Pure, for node --test. The server checks everything again (backend/src/billing).
import {
  BANK_REF_PATTERN,
  DAY_MS,
  LIMIT_WARNING,
  ENDING_SOON_DAYS,
  isoDay,
  limitLevel,
  poolOf,
  semesterBounds,
  subscriptionQuote,
  subscriptionState,
  toMillis,
  topUpQuote,
} from '../utils/billing.js';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const wholeNumber = (v, min, max) => {
  const n = Number(v);
  return String(v ?? '').trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
};
const blank = (v) => String(v ?? '').trim() === '';
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
export const words = (n) => `${Number(n || 0).toLocaleString('en-IN')} words`;

// ── states ───────────────────────────────────────────────────────────────────────────────

export const STATUS_PILL = {
  running: { tone: 'ok', label: 'Running' },
  ending: { tone: 'warn', label: 'Ends soon' },
  scheduled: { tone: 'info', label: 'Starts later' },
  pending: { tone: 'warn', label: 'Waiting for payment' },
  suspended: { tone: 'bad', label: 'Suspended' },
  expired: { tone: 'mute', label: 'Ended' },
  cancelled: { tone: 'mute', label: 'Cancelled' },
  none: { tone: 'mute', label: 'No subscription' },
};

export const INVOICE_PILL = {
  unpaid: { tone: 'warn', label: 'Unpaid' },
  paid: { tone: 'ok', label: 'Paid' },
  void: { tone: 'mute', label: 'Void' },
};

export const INVOICE_KIND = { subscription: 'Semester subscription', topup: 'Extra words', seats: 'More students' };

/** A subscription with its state and pool, as every screen shows it. */
export function withState(sub, now = Date.now()) {
  return { ...sub, state: subscriptionState(sub, now), pool: poolOf(sub) };
}

/** The institution's subscription to show: the running one, else the next paid one, else the newest. */
export function currentSubscription(subs = [], now = Date.now()) {
  const rows = subs.map((s) => withState(s, now));
  const by = (...statuses) => rows.filter((s) => statuses.includes(s.state.status)).sort((a, b) => toMillis(a.startsAt) - toMillis(b.startsAt));
  return by('running', 'ending')[0] || by('suspended')[0] || by('scheduled')[0] || by('pending')[0]
    || rows.sort((a, b) => (toMillis(b.startsAt) ?? 0) - (toMillis(a.startsAt) ?? 0))[0] || null;
}

/** "1 March 2027" for an ISO day or a time; semester ends are exclusive, so pass `last` for the last day. */
export function day(value, { last = false } = {}) {
  const ms = typeof value === 'string' && DAY_PATTERN.test(value) ? Date.parse(`${value}T00:00:00Z`) : toMillis(value);
  if (ms == null) return '';
  return new Date(last ? ms - DAY_MS : ms).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
}

/** "15 February to 30 June 2027" for a subscription's dates (the end is exclusive). */
export const periodLabel = (startsAt, endsAt) => `${day(startsAt)} to ${day(endsAt, { last: true })}`;

/** Its last day, as "YYYY-MM-DD" (the stored end is the day after). */
export const lastDayOf = (endsAt) => (toMillis(endsAt) == null ? '' : isoDay(toMillis(endsAt) - DAY_MS));

// ── the college admin's view ─────────────────────────────────────────────────────────────

/** The banner on the college admin's home and Plan screen. `summary` is the server's subscriptionSummary. */
export function planHeadline(summary, now = Date.now()) {
  const name = summary?.planName ? `${summary.planName}: ` : '';
  const days = summary?.daysLeft;
  // daysLeft counts to the end; a scheduled one is told how long until it starts.
  const untilStart = Math.max(1, Math.ceil(((toMillis(summary?.startsAt) ?? now) - now) / DAY_MS));
  switch (summary?.status) {
    case 'running':
      return { tone: 'ok', title: `${name}${plural(days, 'day')} left`, text: 'Lecturers can make assignments, and handed-in work is checked while words are left.' };
    case 'ending':
      return { tone: 'warn', title: `${name}${plural(days, 'day')} left`, text: 'Ask Peerlytics for next semester’s invoice so there is no break.' };
    case 'scheduled':
      return { tone: 'info', title: `${name}starts in ${plural(untilStart, 'day')}`, text: 'It is paid for. Lecturers can make assignments from its first day.' };
    case 'pending':
      return { tone: 'warn', title: `${name}waiting for payment`, text: 'It starts once Peerlytics finds the transfer for its invoice in the bank statement.' };
    case 'suspended':
      return { tone: 'bad', title: `${name}suspended`, text: 'Lecturers cannot make assignments and work is handed in without the AI check. Contact Peerlytics.' };
    case 'expired':
      return { tone: 'bad', title: 'Your subscription has ended', text: 'Students can still write and hand in, without the AI check. Ask Peerlytics for a new semester.' };
    default:
      return { tone: 'info', title: 'No subscription yet', text: 'Ask Peerlytics for a semester subscription for your students.' };
  }
}

/** The "Needs attention" items on the college overview. */
export function needsAttention({ summary = null, unpaidInvoices = 0 }) {
  const items = [];
  if (unpaidInvoices > 0) {
    items.push({ tone: 'warn', title: `${plural(unpaidInvoices, 'invoice')} to pay.`, text: 'Pay by bank transfer with the invoice number as the reference.', go: 'ca-plan', action: 'Invoices' });
  }
  const status = summary?.status || 'none';
  if (status === 'none') return [...items, { tone: 'warn', title: 'You have no subscription yet.', text: 'Students can write and hand in; the AI check and assignments need a subscription.', go: 'ca-plan', action: 'Plan' }];
  if (status === 'expired') items.push({ tone: 'bad', title: 'Your subscription has ended.', text: 'Work is handed in without the AI check until the next one starts.', go: 'ca-plan', action: 'Plan' });
  if (status === 'suspended') items.push({ tone: 'bad', title: 'Your subscription is suspended.', text: 'Contact Peerlytics.', go: 'ca-plan', action: 'Plan' });
  if (status === 'ending') items.push({ tone: summary.daysLeft <= 3 ? 'bad' : 'warn', title: `Your subscription ends in ${plural(summary.daysLeft, 'day')}.`, text: 'Ask for next semester’s invoice.', go: 'ca-plan', action: 'Plan' });
  if (!['running', 'ending'].includes(status)) return items;
  const pool = summary.pool || poolOf(null);
  const wordsLevel = limitLevel(pool.used, pool.total);
  if (wordsLevel === 'full') items.push({ tone: 'bad', title: 'All AI-check words are used.', text: 'Work is still handed in, without the AI check, until more words are bought.', go: 'ca-usage', action: 'Usage' });
  else if (wordsLevel === 'near') items.push({ tone: 'warn', title: `${Math.round(pool.share * 100)}% of the AI-check words are used.`, text: `${words(pool.left)} are left.`, go: 'ca-usage', action: 'Usage' });
  else if (summary.runsOut) items.push({ tone: 'info', title: 'At this pace the words run out before the semester ends.', text: `About ${words(summary.projected)} of ${words(pool.total)} would be used.`, go: 'ca-usage', action: 'Usage' });
  const seatsLevel = limitLevel(summary.studentsCounted, summary.seats);
  if (seatsLevel === 'full') items.push({ tone: 'bad', title: 'All student seats are taken.', text: 'New students cannot join assignments. Ask Peerlytics for more seats.', go: 'ca-plan', action: 'Plan' });
  else if (seatsLevel === 'near') items.push({ tone: 'warn', title: `${summary.studentsCounted} of ${summary.seats} student seats are taken.`, text: 'When they run out, new students cannot join assignments.', go: 'ca-plan', action: 'Plan' });
  return items;
}

// ── the super admin's view ───────────────────────────────────────────────────────────────

/** How long something has waited, in words: "just now", "25 min", "3 h", "2 days". */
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

export const SOON_DAYS = 14;

/**
 * The super admin's home: unpaid invoices (overdue first), registrations waiting, subscriptions
 * ending within 14 days, pools at 80% or more, and the list of things to do.
 */
export function superHome({ unpaid = [], requests = [], subs = [], now = Date.now() }) {
  const today = isoDay(now);
  const invoices = [...unpaid].sort((a, b) => String(a.dueOn).localeCompare(String(b.dueOn)));
  const overdue = invoices.filter((i) => i.dueOn && i.dueOn < today);
  const at = (x) => toMillis(x.createdAt ?? x.requestedAt) ?? now;
  const reqs = [...requests].sort((a, b) => at(a) - at(b));
  const rows = subs.map((s) => withState(s, now));
  const ending = rows.filter((s) => ['running', 'ending'].includes(s.state.status) && s.state.daysLeft <= SOON_DAYS).sort((a, b) => a.state.daysLeft - b.state.daysLeft);
  const lowPools = rows.filter((s) => ['running', 'ending'].includes(s.state.status) && s.pool.total > 0 && s.pool.share >= LIMIT_WARNING).sort((a, b) => b.pool.share - a.pool.share);
  const todo = [];
  if (invoices.length) {
    todo.push({
      tone: overdue.length ? 'bad' : 'warn',
      title: `${plural(invoices.length, 'invoice')} unpaid`,
      text: overdue.length ? `${overdue.length} past the due date. Check the bank statement.` : 'Match them with the bank statement.',
      go: 'sa-invoices',
      action: 'Invoices',
    });
  }
  if (reqs.length) todo.push({ tone: 'warn', title: `${plural(reqs.length, 'institution request')}`, text: `The oldest has waited ${waitingFor(at(reqs[0]), now)}.`, go: 'sa-colleges', action: 'Review' });
  if (ending.length) todo.push({ tone: 'info', title: `${ending.length === 1 ? '1 subscription ends' : `${ending.length} subscriptions end`} within ${SOON_DAYS} days`, text: 'Offer next semester’s invoice.', go: 'sa-subs', action: 'Subscriptions' });
  if (lowPools.length) todo.push({ tone: 'warn', title: `${plural(lowPools.length, 'institution')} at ${Math.round(LIMIT_WARNING * 100)}% of their words or more`, text: 'They may need a top-up.', go: 'sa-subs', action: 'Subscriptions' });
  return { invoices, overdue, requests: reqs, ending, lowPools, todo };
}

export const SUBSCRIPTION_FILTERS = ['all', 'running', 'ending', 'scheduled', 'pending', 'suspended', 'expired', 'cancelled'];

/** Subscriptions for the table: with state and pool, filtered, by institution then newest first. */
export function subscriptionRows(subs = [], { now = Date.now(), filter = 'all', collegeId = 'all' } = {}) {
  return subs
    .map((s) => withState(s, now))
    .filter((s) => (filter === 'all' || s.state.status === filter) && (collegeId === 'all' || s.collegeId === collegeId))
    .sort((a, b) => String(a.collegeName || '').localeCompare(String(b.collegeName || '')) || (toMillis(b.startsAt) ?? 0) - (toMillis(a.startsAt) ?? 0));
}

/** Can this subscription be topped up, given more seats, suspended, resumed, cancelled or renewed? */
export function subscriptionActions(sub, now = Date.now()) {
  const { status } = subscriptionState(sub, now);
  const live = ['running', 'ending', 'scheduled'].includes(status);
  return {
    topUp: (live || status === 'suspended') && sub?.plan?.extraPer1000 != null,
    topUpCustom: live || status === 'suspended',
    seats: live || status === 'suspended',
    suspend: live,
    resume: status === 'suspended',
    cancel: status === 'pending',
    renew: live || ['expired', 'suspended'].includes(status),
  };
}

/**
 * "Renew next semester in one click": the same length again, starting the day after this one ends.
 * Returns { startOn, endOn } as "YYYY-MM-DD".
 */
export function nextSemesterDates(sub) {
  const start = toMillis(sub?.startsAt);
  const end = toMillis(sub?.endsAt);
  if (start == null || end == null || end <= start) return { startOn: '', endOn: '' };
  return { startOn: isoDay(end), endOn: isoDay(end + (end - start) - DAY_MS) };
}

// ── invoices ─────────────────────────────────────────────────────────────────────────────

export const INVOICE_TABS = ['unpaid', 'paid', 'void'];

export function invoiceCounts(invoices = []) {
  const counts = { unpaid: 0, paid: 0, void: 0 };
  for (const i of invoices) if (i.status in counts) counts[i.status] += 1;
  return counts;
}

/** Invoices in a tab matching a number, institution or bank reference. Unpaid: due first; others: newest first. */
export function invoiceRows(invoices = [], tab = 'unpaid', search = '') {
  const q = search.trim().toUpperCase();
  const rows = invoices.filter(
    (i) => i.status === tab && (!q || [i.number, i.collegeName, i.payment?.bankRef].some((v) => String(v || '').toUpperCase().includes(q)))
  );
  return tab === 'unpaid'
    ? rows.sort((a, b) => String(a.dueOn).localeCompare(String(b.dueOn)) || String(a.number).localeCompare(String(b.number)))
    : rows.sort((a, b) => String(b.number).localeCompare(String(a.number)));
}

/** Is an unpaid invoice past its due date? */
export const isOverdue = (invoice, now = Date.now()) => invoice?.status === 'unpaid' && Boolean(invoice.dueOn) && invoice.dueOn < isoDay(now);

/** Errors for recording the bank transfer that pays an invoice. `today` is "YYYY-MM-DD". */
export function invoicePaymentErrors(f, invoice, today) {
  const e = {};
  if (Number(f.amountNu) !== Number(invoice?.totalNu)) e.amountNu = `The invoice is for Nu. ${Number(invoice?.totalNu || 0).toLocaleString('en-IN')}. A different amount needs a new invoice.`;
  if (!DAY_PATTERN.test(String(f.paidOn || ''))) e.paidOn = 'Enter the day the money arrived.';
  else if (f.paidOn > today) e.paidOn = 'The date cannot be in the future.';
  if (!BANK_REF_PATTERN.test(String(f.bankRef || '').trim().toUpperCase())) e.bankRef = 'Enter the journal number or reference from the bank statement (4 to 40 letters, digits or hyphens).';
  return e;
}

export const invoicePaymentPayload = (f) => ({ amountNu: Number(f.amountNu), paidOn: f.paidOn, bankRef: String(f.bankRef).trim().toUpperCase() });

export const INVOICE_CSV_COLUMNS = [
  { key: 'number', label: 'Invoice' },
  { key: 'issued', label: 'Issued' },
  { key: 'due', label: 'Due' },
  { key: 'college', label: 'Institution' },
  { key: 'kind', label: 'For' },
  { key: 'plan', label: 'Plan' },
  { key: 'seats', label: 'Students' },
  { key: 'words', label: 'Words' },
  { key: 'total', label: 'Total (Nu.)' },
  { key: 'status', label: 'Status' },
  { key: 'paidOn', label: 'Paid on' },
  { key: 'bankRef', label: 'Bank reference' },
];

export const invoiceCsvRows = (invoices = []) =>
  invoices.map((i) => ({
    number: i.number || i.id || '',
    issued: toMillis(i.issuedAt) == null ? '' : isoDay(toMillis(i.issuedAt)),
    due: i.dueOn || '',
    college: i.collegeName || '',
    kind: INVOICE_KIND[i.kind] || i.kind || '',
    plan: i.planName || '',
    seats: i.seats || '',
    words: i.words || '',
    total: i.totalNu ?? '',
    status: INVOICE_PILL[i.status]?.label || i.status || '',
    paidOn: i.payment?.paidOn || '',
    bankRef: i.payment?.bankRef || '',
  }));

// ── forms ────────────────────────────────────────────────────────────────────────────────

export const NEW_PLAN = { name: '', pricePerStudent: '', wordsPerStudent: '3000', extraPer1000: '', semesterStart: '', semesterEnd: '', maxStudents: '' };

export const planToForm = (p) => ({
  name: p.name || '',
  pricePerStudent: String(p.pricePerStudent ?? ''),
  wordsPerStudent: String(p.wordsPerStudent ?? ''),
  extraPer1000: p.extraPer1000 == null ? '' : String(p.extraPer1000),
  semesterStart: p.semesterStart || '',
  semesterEnd: p.semesterEnd || '',
  maxStudents: p.maxStudents == null ? '' : String(p.maxStudents),
});

/** { field: message } for the plan form; {} when it can be saved. */
export function planFormErrors(f) {
  const e = {};
  if (String(f.name || '').trim().length < 2) e.name = 'Give the plan a name.';
  if (!wholeNumber(f.pricePerStudent, 0, 10_000_000)) e.pricePerStudent = 'Use a whole number of ngultrum, 0 or more.';
  if (!wholeNumber(f.wordsPerStudent, 100, 10_000_000)) e.wordsPerStudent = 'Use 100 words or more.';
  if (!blank(f.extraPer1000) && !wholeNumber(f.extraPer1000, 0, 10_000_000)) e.extraPer1000 = 'Use a whole number, or leave it empty for no top-ups.';
  if (!blank(f.maxStudents) && !wholeNumber(f.maxStudents, 1, 1_000_000)) e.maxStudents = 'Use 1 or more, or leave it empty for no limit.';
  const start = String(f.semesterStart || '');
  const end = String(f.semesterEnd || '');
  if (Boolean(start) !== Boolean(end)) e.semesterEnd = 'Give both semester dates, or neither.';
  else if (start && end < start) e.semesterEnd = 'The semester ends before it starts.';
  return e;
}

export const planPayload = (f) => ({
  name: String(f.name).trim(),
  pricePerStudent: Number(f.pricePerStudent),
  wordsPerStudent: Number(f.wordsPerStudent),
  extraPer1000: blank(f.extraPer1000) ? null : Number(f.extraPer1000),
  semesterStart: f.semesterStart || null,
  semesterEnd: f.semesterEnd || null,
  maxStudents: blank(f.maxStudents) ? null : Number(f.maxStudents),
});

/** The price calculator: what a number of students costs on a plan, and the words they bring. */
export function priceQuote(plan, seats) {
  if (!plan || !wholeNumber(seats, 1, 100_000)) return null;
  const q = subscriptionQuote(plan, Number(seats));
  return { ...q, perStudent: Number(plan.pricePerStudent) || 0, wordsPerStudent: Number(plan.wordsPerStudent) || 0 };
}

/** Errors for a new (or renewed) subscription. `plan` is the chosen plan, if any. */
export function subscriptionFormErrors(f, plan, { needsCollege = true } = {}) {
  const e = {};
  if (needsCollege && !f.collegeId) e.collegeId = 'Choose the institution.';
  if (needsCollege && !plan) e.planId = 'Choose a plan.';
  if (!wholeNumber(f.seats, 1, 100_000)) e.seats = 'Use a whole number of students, 1 or more.';
  else if (plan?.maxStudents && Number(f.seats) > plan.maxStudents) e.seats = `This plan allows at most ${plan.maxStudents.toLocaleString('en-IN')} students.`;
  if (!DAY_PATTERN.test(String(f.startOn || ''))) e.startOn = 'Enter the first day.';
  if (!DAY_PATTERN.test(String(f.endOn || ''))) e.endOn = 'Enter the last day.';
  else if (!e.startOn) {
    const { startsAt, endsAt } = semesterBounds(f.startOn, f.endOn);
    if (endsAt <= startsAt) e.endOn = 'The last day is before the first.';
    else if (endsAt - startsAt > 2 * 366 * DAY_MS) e.endOn = 'Use at most two years.';
  }
  return e;
}

/** Errors for a top-up. `price` is the price per 1,000 words (the plan's or one typed in). */
export function topUpErrors(f, { needsPrice }) {
  const e = {};
  if (!wholeNumber(f.words, 1, 10_000_000)) e.words = 'Use a whole number of words.';
  if (needsPrice && !wholeNumber(f.pricePer1000, 0, 10_000_000)) e.pricePer1000 = 'This plan has no top-up price: enter one.';
  return e;
}

/** What a top-up costs: rounded up to the thousand words. */
export const topUpPrice = (per1000, wordCount) => (wholeNumber(wordCount, 1, 10_000_000) && per1000 != null ? topUpQuote({ extraPer1000: per1000 }, Number(wordCount)) : null);

export function seatsErrors(f, sub) {
  const e = {};
  if (!wholeNumber(f.seats, 1, 100_000)) e.seats = 'Use a whole number of students, 1 or more.';
  else if (sub?.plan?.maxStudents && sub.seats + Number(f.seats) > sub.plan.maxStudents) e.seats = `The plan allows at most ${sub.plan.maxStudents} students; ${sub.seats} are paid for.`;
  return e;
}

/**
 * Errors for Payment settings. `saved` is what is stored now: a changed account number must be
 * typed twice, because a typo sends real money to the wrong account (PEER-36).
 */
export const accountDigits = (value) => String(value || '').replace(/\D/g, '');
export const accountNumberChanged = (form, saved) => accountDigits(form.accountNumber) !== accountDigits(saved?.accountNumber);

export function settingsFormErrors(f, saved = null) {
  const e = {};
  if (String(f.accountName || '').trim().length < 2) e.accountName = 'Enter the account name.';
  if (!/^[0-9 -]{6,30}$/.test(String(f.accountNumber || '').trim())) e.accountNumber = 'Use digits, spaces or hyphens.';
  if (String(f.bank || '').trim().length < 2) e.bank = 'Enter the bank.';
  if (!wholeNumber(f.dueDays, 0, 90)) e.dueDays = 'Use 0 to 90 days.';
  if (String(f.invoiceNote || '').length > 1_000) e.invoiceNote = 'Keep it to 1,000 characters.';
  if (String(f.refundPolicy || '').trim().length < 3) e.refundPolicy = 'Enter the refund policy.';
  if (!e.accountNumber && accountNumberChanged(f, saved) && accountDigits(f.accountNumberConfirm) !== accountDigits(f.accountNumber)) {
    e.accountNumberConfirm = 'Type the same account number again.';
  }
  return e;
}

export const settingsPayload = (f) => ({
  accountName: f.accountName.trim(),
  accountNumber: f.accountNumber.trim(),
  bank: f.bank.trim(),
  dueDays: Number(f.dueDays),
  invoiceNote: String(f.invoiceNote || '').trim(),
  refundPolicy: f.refundPolicy.trim(),
});

// ── pilot testing (PEER-52) ──────────────────────────────────────────────────────────────

export const NEW_PILOT = { name: '', type: 'college', email: '', days: '30', seats: '50', wordsPerStudent: '3000' };
const PILOT_LIMITS = { days: [1, 365], seats: [1, 10_000], wordsPerStudent: [0, 1_000_000] };

export function pilotFormErrors(f) {
  const errors = {};
  if (f.name.trim().length < 2) errors.name = 'Enter the institution’s name.';
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(f.email.trim())) errors.email = 'Enter their email address.';
  for (const [key, [min, max]] of Object.entries(PILOT_LIMITS)) {
    if (!wholeNumber(f[key], min, max)) errors[key] = `Use a whole number from ${min.toLocaleString('en-IN')} to ${max.toLocaleString('en-IN')}.`;
  }
  return errors;
}

export const pilotPayload = (f) => ({
  name: f.name.trim(),
  type: f.type,
  email: f.email.trim().toLowerCase(),
  ...Object.fromEntries(Object.keys(PILOT_LIMITS).map((key) => [key, Number(f[key])])),
});

export { ENDING_SOON_DAYS };

// ── the printed invoice ──────────────────────────────────────────────────────────────────

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const belowHundred = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`);
const belowThousand = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', belowHundred(n % 100)].filter(Boolean).join(' ');

/** "Ngultrum Twenty-Five Thousand only", in the Indian system (lakh, crore) used on Bhutanese bills. */
export function nuInWords(amount) {
  let n = Math.floor(Math.abs(Number(amount) || 0));
  if (n === 0) return 'Ngultrum Zero only';
  const parts = [];
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1_000, 'Thousand']]) {
    const count = Math.floor(n / size);
    if (count) parts.push(`${count >= 100 ? nuInWords(count).replace(/^Ngultrum | only$/g, '') : belowHundred(count)} ${name}`);
    n %= size;
  }
  if (n) parts.push(belowThousand(n));
  return `Ngultrum ${parts.join(' ')} only`;
}

/** What the printed invoice shows, from the invoice and the payment settings. */
export function invoiceView(invoice, settings = {}) {
  const lines = (invoice?.lines || []).map((l) => ({ ...l, unitLabel: l.unit === '1,000 words' ? 'per 1,000 words' : `per ${l.unit || 'item'}` }));
  const total = Number(invoice?.totalNu) || lines.reduce((sum, l) => sum + (Number(l.amountNu) || 0), 0);
  return {
    number: invoice?.number || invoice?.id || '',
    kind: INVOICE_KIND[invoice?.kind] || 'Invoice',
    status: invoice?.status || 'unpaid',
    issued: day(invoice?.issuedAt),
    due: day(invoice?.dueOn),
    billTo: invoice?.collegeName || '',
    planName: invoice?.planName || '',
    period: invoice?.period?.startsAt ? periodLabel(invoice.period.startsAt, invoice.period.endsAt) : '',
    words: Number(invoice?.words) || 0,
    lines,
    total,
    totalWords: nuInWords(total),
    payTo: { bank: settings?.bank || '', accountName: settings?.accountName || '', accountNumber: settings?.accountNumber || '' },
    paid: invoice?.status === 'paid' && invoice.payment ? { on: day(invoice.payment.paidOn), bankRef: invoice.payment.bankRef, amount: Number(invoice.payment.amountNu) || 0 } : null,
    voidReason: invoice?.status === 'void' ? invoice.voidReason || '' : '',
    note: settings?.invoiceNote || '',
    refundPolicy: settings?.refundPolicy || '',
  };
}

// ── AI costs and reconciliation (PEER-74) ────────────────────────────────────────────────

const decimal = (v, min, max) => !blank(v) && Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max;
const rounded = (n, places = 6) => Math.round((Number(n) || 0) * 10 ** places) / 10 ** places;

export const NEW_PRICING = { pangramUsdPer1000Words: '', openaiInputUsdPer1M: '', openaiOutputUsdPer1M: '', usdToNu: '', rateOn: '', monthlyCapUsd: '' };

export const pricingToForm = (p) =>
  p
    ? {
      pangramUsdPer1000Words: String(p.pangramUsdPer1000Words ?? ''),
      openaiInputUsdPer1M: String(p.openaiInputUsdPer1M ?? ''),
      openaiOutputUsdPer1M: String(p.openaiOutputUsdPer1M ?? ''),
      usdToNu: String(p.usdToNu ?? ''),
      rateOn: p.rateOn || '',
      monthlyCapUsd: p.monthlyCapUsd == null ? '' : String(p.monthlyCapUsd),
    }
    : { ...NEW_PRICING };

/** Errors for the prices, the exchange rate with its day, and the cap (empty: no cap). `today` is "YYYY-MM-DD". */
export function pricingFormErrors(f, today) {
  const e = {};
  const price = 'Use a price in US dollars, 0 or more (decimals are fine).';
  if (!decimal(f.pangramUsdPer1000Words, 0, 1_000_000)) e.pangramUsdPer1000Words = price;
  if (!decimal(f.openaiInputUsdPer1M, 0, 1_000_000)) e.openaiInputUsdPer1M = price;
  if (!decimal(f.openaiOutputUsdPer1M, 0, 1_000_000)) e.openaiOutputUsdPer1M = price;
  if (!decimal(f.usdToNu, 0.0001, 100_000) || Number(f.usdToNu) <= 0) e.usdToNu = 'Enter how many ngultrum one US dollar is.';
  if (!DAY_PATTERN.test(String(f.rateOn || ''))) e.rateOn = 'Enter the day the rate is from.';
  else if (f.rateOn > today) e.rateOn = 'The rate cannot be from a future day.';
  if (!blank(f.monthlyCapUsd) && !decimal(f.monthlyCapUsd, 0, 1_000_000)) e.monthlyCapUsd = 'Use 0 or more US dollars, or leave it empty for no limit.';
  return e;
}

export const pricingPayload = (f) => ({
  pangramUsdPer1000Words: Number(f.pangramUsdPer1000Words),
  openaiInputUsdPer1M: Number(f.openaiInputUsdPer1M),
  openaiOutputUsdPer1M: Number(f.openaiOutputUsdPer1M),
  usdToNu: Number(f.usdToNu),
  rateOn: f.rateOn,
  monthlyCapUsd: blank(f.monthlyCapUsd) ? null : Number(f.monthlyCapUsd),
});

/** Errors for giving words back (+) or taking them away (−). Never below what is used or being checked. */
export function adjustErrors(f, sub) {
  const e = {};
  const n = Number(f.words);
  if (blank(f.words) || !Number.isInteger(n) || n === 0 || Math.abs(n) > 10_000_000) e.words = 'Use a whole number of words, for example 5000 or -2000.';
  else if (sub) {
    const pool = poolOf(sub);
    if (pool.total + n < pool.used + pool.reserved) e.words = `At most ${(pool.total - pool.used - pool.reserved).toLocaleString('en-IN')} words can be taken away: the rest are used or being checked.`;
  }
  if (String(f.reason || '').trim().length < 3) e.reason = 'Give a reason (at least 3 characters).';
  return e;
}

export const providerBilledErrors = (f) => {
  const e = {};
  if (!decimal(f.pangramUsd, 0, 1_000_000)) e.pangramUsd = 'Use the amount on Pangram’s bill, in US dollars.';
  if (!decimal(f.openaiUsd, 0, 1_000_000)) e.openaiUsd = 'Use the amount on OpenAI’s bill, in US dollars.';
  if (String(f.note || '').length > 500) e.note = 'Keep it to 500 characters.';
  return e;
};

/**
 * The AI costs screen for one month: our estimate against the providers' bills, and per
 * institution the checks, words, cost and the money received that month (paid invoices).
 */
export function costMonthView({ month, spend = null, records = [], invoices = [], pricing = null }) {
  const checks = records.filter((r) => r.kind === 'check');
  const adjustments = records.filter((r) => r.kind === 'adjustment').sort((a, b) => (toMillis(b.at) ?? 0) - (toMillis(a.at) ?? 0));
  const ours = { pangramUsd: rounded(spend?.pangramUsd), openaiUsd: rounded(spend?.openaiUsd), usd: rounded(spend?.usd) };
  const billed = spend?.billed || null;
  const providers = [
    { id: 'pangram', label: 'Pangram (AI detection)', ours: ours.pangramUsd, billed: billed?.pangramUsd ?? null },
    { id: 'openai', label: 'OpenAI (writing analysis)', ours: ours.openaiUsd, billed: billed?.openaiUsd ?? null },
  ].map((p) => ({ ...p, difference: p.billed == null ? null : rounded(p.billed - p.ours) }));
  const rate = Number(pricing?.usdToNu) || null;
  const colleges = new Map();
  const row = (id, name) => colleges.get(id) || { collegeId: id, name: name || id, checks: 0, words: 0, usd: 0, nu: 0, unpriced: 0, receivedNu: 0 };
  for (const r of checks) {
    const x = row(r.collegeId);
    colleges.set(r.collegeId, {
      ...x,
      checks: x.checks + 1,
      words: x.words + (Number(r.words) || 0),
      usd: rounded(x.usd + (Number(r.usd) || 0)),
      nu: Math.round((x.nu + (Number(r.nu) || 0)) * 100) / 100,
      unpriced: x.unpriced + (r.usd == null ? 1 : 0),
    });
  }
  for (const i of invoices) {
    if (i.status !== 'paid' || !String(i.payment?.paidOn || '').startsWith(month)) continue;
    const x = row(i.collegeId, i.collegeName);
    colleges.set(i.collegeId, { ...x, name: i.collegeName || x.name, receivedNu: x.receivedNu + (Number(i.payment?.amountNu ?? i.totalNu) || 0) });
  }
  const byCollege = [...colleges.values()]
    .map((c) => ({ ...c, marginNu: c.unpriced ? null : Math.round((c.receivedNu - c.nu) * 100) / 100 }))
    .sort((a, b) => b.usd - a.usd || String(a.name).localeCompare(String(b.name)));
  const totals = byCollege.reduce((t, c) => ({ checks: t.checks + c.checks, words: t.words + c.words, nu: t.nu + c.nu, receivedNu: t.receivedNu + c.receivedNu }), { checks: 0, words: 0, nu: 0, receivedNu: 0 });
  return {
    month,
    ours,
    usdInNu: rate == null ? null : Math.round(ours.usd * rate * 100) / 100,
    providers,
    billedNote: billed?.note || '',
    byCollege,
    totals: { ...totals, nu: Math.round(totals.nu * 100) / 100 },
    adjustments,
    unpriced: Number(spend?.unpriced) || 0,
    fallbacks: checks.filter((r) => r.detection === false).length,
  };
}

export const AI_COST_CSV_COLUMNS = [
  { key: 'month', label: 'Month' },
  { key: 'college', label: 'Institution' },
  { key: 'checks', label: 'Checks' },
  { key: 'words', label: 'Words counted' },
  { key: 'usd', label: 'Cost (US$)' },
  { key: 'nu', label: 'Cost (Nu.)' },
  { key: 'received', label: 'Received (Nu.)' },
  { key: 'margin', label: 'Received minus cost (Nu.)' },
];

export const aiCostCsvRows = (view) =>
  view.byCollege.map((c) => ({
    month: view.month,
    college: c.name,
    checks: c.checks,
    words: c.words,
    usd: c.usd,
    nu: c.nu,
    received: c.receivedNu,
    margin: c.marginNu ?? '',
  }));
