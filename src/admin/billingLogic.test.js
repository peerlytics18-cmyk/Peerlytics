// PEER-73: plans, semester subscriptions, word pools and invoices as the admin screens show them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS } from '../utils/billing.js';
import {
  AI_COST_CSV_COLUMNS,
  INVOICE_CSV_COLUMNS,
  adjustErrors,
  aiCostCsvRows,
  costMonthView,
  pricingFormErrors,
  pricingPayload,
  pricingToForm,
  providerBilledErrors,
  NEW_PILOT,
  currentSubscription,
  day,
  invoiceCounts,
  invoiceCsvRows,
  invoicePaymentErrors,
  invoicePaymentPayload,
  invoiceRows,
  invoiceView,
  isOverdue,
  lastDayOf,
  needsAttention,
  nextSemesterDates,
  nuInWords,
  periodLabel,
  pilotFormErrors,
  pilotPayload,
  planFormErrors,
  planHeadline,
  planPayload,
  planToForm,
  priceQuote,
  seatsErrors,
  settingsFormErrors,
  settingsPayload,
  subscriptionActions,
  subscriptionFormErrors,
  subscriptionRows,
  superHome,
  topUpErrors,
  topUpPrice,
  waitingFor,
  withState,
} from './billingLogic.js';

const NOW = Date.UTC(2026, 10, 15, 12);
const at = (iso) => Date.parse(`${iso}T00:00:00Z`);
const PLAN = { id: 'sem', name: 'Semester', pricePerStudent: 250, wordsPerStudent: 3000, extraPer1000: 60, maxStudents: 200 };
const sub = (id, extra = {}) => ({
  id, kind: 'semester', status: 'active', collegeId: 'cst', collegeName: 'CST', plan: PLAN, seats: 100,
  startsAt: at('2026-08-01'), endsAt: at('2027-01-01'), wordsTotal: 300_000, wordsUsed: 0, wordsReserved: 0, ...extra,
});

test('amounts in words, as on a Bhutanese bill (lakh and crore)', () => {
  assert.equal(nuInWords(0), 'Ngultrum Zero only');
  assert.equal(nuInWords(25_000), 'Ngultrum Twenty-Five Thousand only');
  assert.equal(nuInWords(125_450), 'Ngultrum One Lakh Twenty-Five Thousand Four Hundred Fifty only');
  assert.equal(nuInWords(10_000_000), 'Ngultrum One Crore only');
  assert.equal(nuInWords(1_234_567_891), 'Ngultrum One Hundred Twenty-Three Crore Forty-Five Lakh Sixty-Seven Thousand Eight Hundred Ninety-One only');
  assert.equal(nuInWords(99.9), 'Ngultrum Ninety-Nine only');
});

test('dates: the stored end is exclusive, so the last day is the one before', () => {
  assert.equal(day('2027-03-01'), '1 March 2027');
  assert.equal(day(at('2027-01-01'), { last: true }), '31 December 2026');
  assert.equal(periodLabel(at('2026-08-01'), at('2027-01-01')), '1 August 2026 to 31 December 2026');
  assert.equal(lastDayOf(at('2027-01-01')), '2026-12-31');
  assert.equal(day(null), '');
});

test('the printed invoice: lines, total in words, where to pay, and the paid or void stamp', () => {
  const invoice = {
    number: 'PL-2026-0007', kind: 'subscription', status: 'unpaid', collegeName: 'CST', planName: 'Semester',
    issuedAt: at('2026-11-01'), dueOn: '2026-11-15', period: { startsAt: at('2026-08-01'), endsAt: at('2027-01-01') }, words: 300_000,
    lines: [{ label: 'Semester: 100 students', qty: 100, unit: 'student', unitNu: 250, amountNu: 25_000 }], totalNu: 25_000,
  };
  const settings = { bank: 'BoB', accountName: 'Peerlytics', accountNumber: '200 123 456', invoiceNote: 'Call us', refundPolicy: 'Seven days.' };
  const v = invoiceView(invoice, settings);
  assert.equal(v.kind, 'Semester subscription');
  assert.equal(v.due, '15 November 2026');
  assert.equal(v.period, '1 August 2026 to 31 December 2026');
  assert.equal(v.lines[0].unitLabel, 'per student');
  assert.equal(v.totalWords, 'Ngultrum Twenty-Five Thousand only');
  assert.deepEqual(v.payTo, { bank: 'BoB', accountName: 'Peerlytics', accountNumber: '200 123 456' });
  assert.equal(v.paid, null);
  const paid = invoiceView({ ...invoice, status: 'paid', payment: { amountNu: 25_000, paidOn: '2026-11-03', bankRef: 'JN123' } }, settings);
  assert.deepEqual(paid.paid, { on: '3 November 2026', bankRef: 'JN123', amount: 25_000 });
  assert.equal(invoiceView({ ...invoice, status: 'void', voidReason: 'Wrong seats' }).voidReason, 'Wrong seats');
  assert.equal(invoiceView({ lines: [{ amountNu: 60, unit: '1,000 words' }, { amountNu: 40 }] }).total, 100, 'the total from the lines when none is stored');
  assert.equal(invoiceView({ lines: [{ amountNu: 60, unit: '1,000 words' }] }).lines[0].unitLabel, 'per 1,000 words');
});

test('plan form: whole numbers, optional top-up price and limit, both semester dates or neither', () => {
  const ok = { name: 'Semester', pricePerStudent: '250', wordsPerStudent: '3000', extraPer1000: '', semesterStart: '', semesterEnd: '', maxStudents: '' };
  assert.deepEqual(planFormErrors(ok), {});
  assert.deepEqual(planPayload(ok), { name: 'Semester', pricePerStudent: 250, wordsPerStudent: 3000, extraPer1000: null, semesterStart: null, semesterEnd: null, maxStudents: null });
  const bad = planFormErrors({ name: 'S', pricePerStudent: '-1', wordsPerStudent: '50', extraPer1000: '1.5', semesterStart: '2027-02-01', semesterEnd: '', maxStudents: '0' });
  assert.deepEqual(Object.keys(bad).sort(), ['extraPer1000', 'maxStudents', 'name', 'pricePerStudent', 'semesterEnd', 'wordsPerStudent']);
  assert.match(planFormErrors({ ...ok, semesterStart: '2027-06-30', semesterEnd: '2027-02-01' }).semesterEnd, /before it starts/);
  assert.deepEqual(planFormErrors(planToForm(PLAN)), {});
  const { id, ...stored } = PLAN;
  assert.equal(id, 'sem');
  assert.deepEqual(planPayload(planToForm(PLAN)), { ...stored, semesterStart: null, semesterEnd: null }, 'a plan opened and saved again is unchanged');
});

test('price calculator: students × price, and the words they bring', () => {
  assert.deepEqual(priceQuote(PLAN, '120'), { seats: 120, amountNu: 30_000, words: 360_000, perStudent: 250, wordsPerStudent: 3000 });
  assert.equal(priceQuote(PLAN, '0'), null);
  assert.equal(priceQuote(PLAN, '1.5'), null);
  assert.equal(priceQuote(null, '10'), null);
});

test('new subscription: institution, plan, seats within the plan limit, real dates', () => {
  const f = { collegeId: 'cst', seats: '100', startOn: '2027-02-15', endOn: '2027-06-30' };
  assert.deepEqual(subscriptionFormErrors(f, PLAN), {});
  assert.deepEqual(Object.keys(subscriptionFormErrors({ collegeId: '', seats: '', startOn: '', endOn: '' }, null)).sort(), ['collegeId', 'endOn', 'planId', 'seats', 'startOn']);
  assert.match(subscriptionFormErrors({ ...f, seats: '201' }, PLAN).seats, /at most 200/);
  assert.match(subscriptionFormErrors({ ...f, endOn: '2027-02-01' }, PLAN).endOn, /before the first/);
  assert.match(subscriptionFormErrors({ ...f, endOn: '2029-06-30' }, PLAN).endOn, /two years/);
  // Renewing: the institution and plan are already known.
  assert.deepEqual(subscriptionFormErrors({ seats: '10', startOn: '2027-02-15', endOn: '2027-06-30' }, null, { needsCollege: false }), {});
});

test('top-ups and more students', () => {
  assert.deepEqual(topUpErrors({ words: '5000' }, { needsPrice: false }), {});
  assert.ok(topUpErrors({ words: '0' }, { needsPrice: false }).words);
  assert.ok(topUpErrors({ words: '5000', pricePer1000: '' }, { needsPrice: true }).pricePer1000);
  assert.deepEqual(topUpPrice(60, '2500'), { words: 3000, amountNu: 180 }, 'rounded up to the thousand');
  assert.equal(topUpPrice(null, '2500'), null);
  assert.equal(topUpPrice(60, 'x'), null);
  assert.deepEqual(seatsErrors({ seats: '100' }, sub('s')), {});
  assert.match(seatsErrors({ seats: '101' }, sub('s')).seats, /at most 200/);
  assert.ok(seatsErrors({ seats: '0' }, sub('s')).seats);
});

test('recording a payment: the exact amount, a past day and a bank reference', () => {
  const invoice = { totalNu: 25_000 };
  const f = { amountNu: '25000', paidOn: '2026-11-14', bankRef: ' jn-1234 ' };
  assert.deepEqual(invoicePaymentErrors(f, invoice, '2026-11-15'), {});
  assert.deepEqual(invoicePaymentPayload(f), { amountNu: 25_000, paidOn: '2026-11-14', bankRef: 'JN-1234' });
  const bad = invoicePaymentErrors({ amountNu: '24000', paidOn: '2026-11-16', bankRef: 'x' }, invoice, '2026-11-15');
  assert.deepEqual(Object.keys(bad).sort(), ['amountNu', 'bankRef', 'paidOn']);
  assert.match(bad.amountNu, /new invoice/);
  assert.ok(invoicePaymentErrors({ ...f, paidOn: '' }, invoice, '2026-11-15').paidOn);
});

test('invoice tabs: counts, search by number, institution or bank reference, due first while unpaid', () => {
  const list = [
    { number: 'PL-2026-0002', status: 'unpaid', dueOn: '2026-11-20', collegeName: 'GCIT' },
    { number: 'PL-2026-0001', status: 'unpaid', dueOn: '2026-11-10', collegeName: 'CST' },
    { number: 'PL-2026-0003', status: 'paid', collegeName: 'CST', payment: { bankRef: 'JN77' } },
    { number: 'PL-2026-0004', status: 'paid', collegeName: 'GCIT' },
    { number: 'PL-2026-0005', status: 'void', collegeName: 'CST' },
  ];
  assert.deepEqual(invoiceCounts(list), { unpaid: 2, paid: 2, void: 1 });
  assert.deepEqual(invoiceRows(list, 'unpaid').map((i) => i.number), ['PL-2026-0001', 'PL-2026-0002']);
  assert.deepEqual(invoiceRows(list, 'paid').map((i) => i.number), ['PL-2026-0004', 'PL-2026-0003']);
  assert.deepEqual(invoiceRows(list, 'paid', 'jn77').map((i) => i.number), ['PL-2026-0003']);
  assert.deepEqual(invoiceRows(list, 'unpaid', 'gcit').map((i) => i.number), ['PL-2026-0002']);
  assert.equal(isOverdue(list[1], NOW), true);
  assert.equal(isOverdue(list[0], NOW), false);
  assert.equal(isOverdue({ ...list[1], status: 'paid' }, NOW), false);
});

test('invoice CSV: one row per invoice with every column', () => {
  const [row] = invoiceCsvRows([{ number: 'PL-2026-0003', issuedAt: at('2026-11-01'), dueOn: '2026-11-15', collegeName: 'CST', kind: 'topup', planName: 'Semester', words: 5000, totalNu: 300, status: 'paid', payment: { paidOn: '2026-11-02', bankRef: 'JN1' } }]);
  assert.deepEqual(row, { number: 'PL-2026-0003', issued: '2026-11-01', due: '2026-11-15', college: 'CST', kind: 'Extra words', plan: 'Semester', seats: '', words: 5000, total: 300, status: 'Paid', paidOn: '2026-11-02', bankRef: 'JN1' });
  assert.deepEqual(Object.keys(row).sort(), INVOICE_CSV_COLUMNS.map((c) => c.key).sort());
});

test('payment settings: account typed twice when it changes, days to pay, note and refunds', () => {
  const s = { accountName: 'Peerlytics', accountNumber: '200 123 456', accountNumberConfirm: '', bank: 'BoB', dueDays: '14', invoiceNote: '', refundPolicy: 'Seven days.' };
  assert.deepEqual(settingsFormErrors(s, s), {});
  assert.ok(settingsFormErrors(s, null).accountNumberConfirm, 'a first account number is typed twice');
  assert.deepEqual(settingsFormErrors({ ...s, accountNumberConfirm: '200-123-456' }, null), {});
  assert.ok(settingsFormErrors({ ...s, dueDays: '91' }, s).dueDays);
  assert.ok(settingsFormErrors({ ...s, invoiceNote: 'x'.repeat(1001) }, s).invoiceNote);
  assert.ok(settingsFormErrors({ ...s, accountNumber: 'abc' }, s).accountNumber);
  assert.deepEqual(settingsPayload({ ...s, invoiceNote: ' Call us ' }), { accountName: 'Peerlytics', accountNumber: '200 123 456', bank: 'BoB', dueDays: 14, invoiceNote: 'Call us', refundPolicy: 'Seven days.' });
});

test('pilot form: students and words per student', () => {
  const f = { ...NEW_PILOT, name: 'Pilot College', email: ' Admin@Pilot.bt ' };
  assert.deepEqual(pilotFormErrors(f), {});
  assert.deepEqual(pilotPayload(f), { name: 'Pilot College', type: 'college', email: 'admin@pilot.bt', days: 30, seats: 50, wordsPerStudent: 3000 });
  assert.deepEqual(Object.keys(pilotFormErrors({ ...f, name: '', email: 'x', days: '0', seats: '', wordsPerStudent: '-1' })).sort(), ['days', 'email', 'name', 'seats', 'wordsPerStudent']);
});

test('college home: the headline says how long is left, or how long until it starts', () => {
  assert.equal(planHeadline({ status: 'running', daysLeft: 40, planName: 'Semester' }).title, 'Semester: 40 days left');
  assert.equal(planHeadline({ status: 'ending', daysLeft: 1 }).tone, 'warn');
  assert.equal(planHeadline({ status: 'scheduled', daysLeft: 120, startsAt: NOW + 10 * DAY_MS }, NOW).title, 'starts in 10 days');
  assert.equal(planHeadline({ status: 'pending' }).tone, 'warn');
  assert.equal(planHeadline({ status: 'suspended' }).tone, 'bad');
  assert.equal(planHeadline(null).title, 'No subscription yet');
});

test('college home: needs attention for invoices, the state, the word pool and the seats', () => {
  const titles = (args) => needsAttention(args).map((i) => i.title);
  assert.deepEqual(titles({ summary: null }), ['You have no subscription yet.']);
  assert.deepEqual(titles({ summary: null, unpaidInvoices: 2 }), ['2 invoices to pay.', 'You have no subscription yet.']);
  assert.deepEqual(titles({ summary: { status: 'expired' } }), ['Your subscription has ended.']);
  const running = { status: 'running', daysLeft: 40, seats: 100, studentsCounted: 10, pool: { total: 1000, used: 100, reserved: 0, left: 900, share: 0.1 } };
  assert.deepEqual(titles({ summary: running }), []);
  assert.deepEqual(titles({ summary: { ...running, pool: { total: 1000, used: 850, reserved: 0, left: 150, share: 0.85 } } }), ['85% of the AI-check words are used.']);
  assert.deepEqual(titles({ summary: { ...running, pool: { total: 1000, used: 1000, reserved: 0, left: 0, share: 1 } } }), ['All AI-check words are used.']);
  assert.deepEqual(titles({ summary: { ...running, runsOut: true, projected: 1500 } }), ['At this pace the words run out before the semester ends.']);
  assert.deepEqual(titles({ summary: { ...running, studentsCounted: 100 } }), ['All student seats are taken.']);
  const ending = needsAttention({ summary: { ...running, status: 'ending', daysLeft: 2 } });
  assert.equal(ending[0].tone, 'bad');
});

test('super admin home: unpaid due first, overdue, requests oldest first, ending and nearly empty pools', () => {
  const home = superHome({
    unpaid: [{ number: 'b', dueOn: '2026-11-30', totalNu: 1 }, { number: 'a', dueOn: '2026-11-01', totalNu: 1 }],
    requests: [{ id: 'new', createdAt: NOW - 60_000 }, { id: 'old', createdAt: NOW - 3 * DAY_MS }],
    subs: [
      sub('ends', { endsAt: NOW + 5 * DAY_MS }),
      sub('full', { collegeId: 'gcit', wordsUsed: 270_000 }),
      sub('pending', { status: 'pending' }),
    ],
    now: NOW,
  });
  assert.deepEqual(home.invoices.map((i) => i.number), ['a', 'b']);
  assert.deepEqual(home.overdue.map((i) => i.number), ['a']);
  assert.deepEqual(home.requests.map((r) => r.id), ['old', 'new']);
  assert.deepEqual(home.ending.map((s) => s.id), ['ends']);
  assert.deepEqual(home.lowPools.map((s) => s.id), ['full']);
  assert.deepEqual(home.todo.map((t) => t.go), ['sa-invoices', 'sa-colleges', 'sa-subs', 'sa-subs']);
  assert.equal(home.todo[0].tone, 'bad');
  assert.deepEqual(superHome({ now: NOW }).todo, []);
  assert.equal(waitingFor(NOW - 3 * DAY_MS, NOW), '3 days');
  assert.equal(waitingFor(NOW - 30_000, NOW), 'just now');
});

test('subscriptions: state and pool per row, filters, and what can be done with each', () => {
  const list = [sub('a', { collegeName: 'GCIT', collegeId: 'gcit' }), sub('b', { status: 'pending' }), sub('c', { status: 'suspended' }), sub('d', { endsAt: at('2026-11-01') })];
  const rows = subscriptionRows(list, { now: NOW });
  assert.deepEqual(rows.map((r) => [r.id, r.state.status]), [['b', 'pending'], ['c', 'suspended'], ['d', 'expired'], ['a', 'running']]);
  assert.deepEqual(subscriptionRows(list, { now: NOW, filter: 'pending' }).map((r) => r.id), ['b']);
  assert.deepEqual(subscriptionRows(list, { now: NOW, collegeId: 'gcit' }).map((r) => r.id), ['a']);
  assert.deepEqual(withState(sub('x', { wordsUsed: 150_000 }), NOW).pool.share, 0.5);
  const actions = (s) => Object.entries(subscriptionActions(s, NOW)).filter(([, v]) => v).map(([k]) => k);
  assert.deepEqual(actions(list[0]), ['topUp', 'topUpCustom', 'seats', 'suspend', 'renew']);
  assert.deepEqual(actions(list[1]), ['cancel']);
  assert.deepEqual(actions(list[2]), ['topUp', 'topUpCustom', 'seats', 'resume', 'renew']);
  assert.deepEqual(actions(list[3]), ['renew']);
  assert.equal(subscriptionActions(sub('n', { plan: { ...PLAN, extraPer1000: null } }), NOW).topUp, false, 'no plan price: only a custom top-up');
});

test('renew next semester: the same length again, from the day after', () => {
  assert.deepEqual(nextSemesterDates(sub('a')), { startOn: '2027-01-01', endOn: '2027-06-02' });
  assert.deepEqual(nextSemesterDates({}), { startOn: '', endOn: '' });
});

test('the institution’s current subscription: running first, then suspended, scheduled, pending, newest', () => {
  const later = sub('later', { startsAt: at('2027-01-01'), endsAt: at('2027-06-01') });
  const pending = sub('p', { status: 'pending' });
  assert.equal(currentSubscription([later, sub('now'), pending], NOW).id, 'now');
  assert.equal(currentSubscription([pending, later], NOW).id, 'later');
  assert.equal(currentSubscription([pending], NOW).id, 'p');
  assert.equal(currentSubscription([sub('old', { endsAt: at('2026-01-01'), startsAt: at('2025-08-01') }), sub('older', { endsAt: at('2025-06-01'), startsAt: at('2025-01-01') })], NOW).id, 'old');
  assert.equal(currentSubscription([], NOW), null);
});

// ── PEER-74 ──────────────────────────────────────────────────────────────────────────────

test('AI prices: decimals in dollars, a rate with a past day, and an optional monthly limit', () => {
  const f = { pangramUsdPer1000Words: '0.5', openaiInputUsdPer1M: '0.25', openaiOutputUsdPer1M: '2', usdToNu: '86.45', rateOn: '2026-12-01', monthlyCapUsd: '' };
  assert.deepEqual(pricingFormErrors(f, '2026-12-20'), {});
  assert.deepEqual(pricingPayload(f), { pangramUsdPer1000Words: 0.5, openaiInputUsdPer1M: 0.25, openaiOutputUsdPer1M: 2, usdToNu: 86.45, rateOn: '2026-12-01', monthlyCapUsd: null });
  assert.equal(pricingPayload({ ...f, monthlyCapUsd: '0' }).monthlyCapUsd, 0, 'a limit of 0 stops every paid check');
  const bad = pricingFormErrors({ pangramUsdPer1000Words: '-1', openaiInputUsdPer1M: 'x', openaiOutputUsdPer1M: '', usdToNu: '0', rateOn: '2026-12-21', monthlyCapUsd: '-5' }, '2026-12-20');
  assert.deepEqual(Object.keys(bad).sort(), ['monthlyCapUsd', 'openaiInputUsdPer1M', 'openaiOutputUsdPer1M', 'pangramUsdPer1000Words', 'rateOn', 'usdToNu']);
  assert.match(bad.rateOn, /future/);
  assert.deepEqual(pricingFormErrors(pricingToForm(pricingPayload(f)), '2026-12-20'), {}, 'saved prices open again unchanged');
  assert.equal(pricingToForm(null).usdToNu, '');
});

test('adjusting words: a whole number other than 0, never below what is used, with a reason', () => {
  const s = sub('a', { wordsTotal: 1_000, wordsUsed: 600, wordsReserved: 100 });
  assert.deepEqual(adjustErrors({ words: '500', reason: 'Failed check' }, s), {});
  assert.deepEqual(adjustErrors({ words: '-300', reason: 'Given twice' }, s), {});
  assert.match(adjustErrors({ words: '-301', reason: 'Too much' }, s).words, /At most 300/);
  assert.ok(adjustErrors({ words: '0', reason: 'Nothing' }, s).words);
  assert.ok(adjustErrors({ words: '1.5', reason: 'Half' }, s).words);
  assert.ok(adjustErrors({ words: '10', reason: '' }, s).reason);
});

test('provider bills: amounts in dollars and a short note', () => {
  assert.deepEqual(providerBilledErrors({ pangramUsd: '12.5', openaiUsd: '0', note: '' }), {});
  assert.deepEqual(Object.keys(providerBilledErrors({ pangramUsd: '', openaiUsd: '-1', note: 'x'.repeat(501) })).sort(), ['note', 'openaiUsd', 'pangramUsd']);
});

test('a month of AI costs: our estimate against the bills, per institution against what was paid', () => {
  const records = [
    { kind: 'check', collegeId: 'cst', words: 200, usd: 0.05, nu: 4.33, detection: true },
    { kind: 'check', collegeId: 'cst', words: 100, usd: 0.02, nu: 1.73, detection: false },
    { kind: 'check', collegeId: 'gcit', words: 50, usd: null, nu: null },
    { kind: 'adjustment', collegeId: 'cst', words: 500, reason: 'Failed check', at: at('2026-11-02') },
    { kind: 'adjustment', collegeId: 'cst', words: -100, reason: 'Twice', at: at('2026-11-05') },
  ];
  const invoices = [
    { status: 'paid', collegeId: 'cst', collegeName: 'CST', totalNu: 25_000, payment: { paidOn: '2026-11-03', amountNu: 25_000 } },
    { status: 'paid', collegeId: 'rub', collegeName: 'RUB', totalNu: 900, payment: { paidOn: '2026-10-30', amountNu: 900 } },
    { status: 'unpaid', collegeId: 'cst', totalNu: 5_000 },
  ];
  const spend = { usd: 0.07, pangramUsd: 0.05, openaiUsd: 0.02, unpriced: 1, billed: { pangramUsd: 0.06, openaiUsd: 0.02, note: 'Nov bills' } };
  const v = costMonthView({ month: '2026-11', spend, records, invoices, pricing: { usdToNu: 86.5 } });
  assert.deepEqual(v.providers.map((p) => [p.id, p.ours, p.billed, p.difference]), [['pangram', 0.05, 0.06, 0.01], ['openai', 0.02, 0.02, 0]]);
  assert.equal(v.usdInNu, 6.06);
  assert.deepEqual(v.byCollege.map((c) => [c.collegeId, c.name, c.checks, c.words, c.usd, c.nu, c.receivedNu, c.marginNu]), [
    ['cst', 'CST', 2, 300, 0.07, 6.06, 25_000, 24_993.94],
    ['gcit', 'gcit', 1, 50, 0, 0, 0, null],
  ]);
  assert.deepEqual([v.totals.checks, v.totals.words, v.totals.receivedNu, v.unpriced, v.fallbacks], [3, 350, 25_000, 1, 1]);
  assert.deepEqual(v.adjustments.map((a) => a.words), [-100, 500], 'newest first');
  assert.equal(v.billedNote, 'Nov bills');
  const [row] = aiCostCsvRows(v);
  assert.deepEqual(row, { month: '2026-11', college: 'CST', checks: 2, words: 300, usd: 0.07, nu: 6.06, received: 25_000, margin: 24_993.94 });
  assert.deepEqual(Object.keys(row).sort(), AI_COST_CSV_COLUMNS.map((c) => c.key).sort());
  const empty = costMonthView({ month: '2026-12' });
  assert.deepEqual([empty.ours.usd, empty.providers[0].billed, empty.usdInNu, empty.byCollege], [0, null, null, []]);
});
