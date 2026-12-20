import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS,
  countWords,
  emailMatchesDomain,
  invoiceNumber,
  isRunning,
  lastMonths,
  limitLevel,
  monthKey,
  monthsBetween,
  normalizeDomain,
  overlaps,
  poolOf,
  roundUpThousands,
  runningOf,
  semesterBounds,
  subscriptionQuote,
  subscriptionState,
  toCsv,
  toMillis,
  topUpQuote,
} from './billing.js';

const NOW = Date.UTC(2026, 10, 15, 12); // 15 Nov 2026
const PLAN = { pricePerStudent: 250, wordsPerStudent: 3_000, extraPer1000: 60 };
const sub = (more) => ({ status: 'active', startsAt: NOW - 10 * DAY_MS, endsAt: NOW + 30 * DAY_MS, ...more });

test('PEER-73: words are counted between spaces and sold by the thousand, rounded up', () => {
  assert.equal(countWords('  one two\nthree\tfour  '), 4);
  assert.equal(countWords(''), 0);
  assert.equal(countWords(null), 0);
  assert.deepEqual([0, 1, 999, 1_000, 1_001, 3_000, 3_001].map(roundUpThousands), [0, 1_000, 1_000, 1_000, 2_000, 3_000, 4_000]);
  assert.equal(roundUpThousands(-5), 0);
});

test('PEER-73: a subscription costs seats × price and brings seats × words; top-ups round up', () => {
  assert.deepEqual(subscriptionQuote(PLAN, 120), { seats: 120, amountNu: 30_000, words: 360_000 });
  assert.deepEqual(subscriptionQuote(PLAN, '2.7'), { seats: 2, amountNu: 500, words: 6_000 });
  assert.deepEqual(topUpQuote(PLAN, 2_500), { words: 3_000, amountNu: 180 });
  assert.deepEqual(topUpQuote({ extraPer1000: null }, 1_000), { words: 1_000, amountNu: 0 });
});

test('PEER-73: invoice numbers and semester dates', () => {
  assert.equal(invoiceNumber(2026, 7), 'PL-2026-0007');
  assert.equal(invoiceNumber(2027, 12345), 'PL-2027-12345');
  const { startsAt, endsAt } = semesterBounds('2027-02-15', '2027-06-30');
  assert.equal(startsAt, Date.UTC(2027, 1, 15));
  assert.equal(endsAt, Date.UTC(2027, 6, 1)); // the whole of 30 June is inside
});

test('PEER-73: where a subscription stands', () => {
  assert.deepEqual(subscriptionState(null, NOW), { status: 'none', daysLeft: null });
  for (const status of ['pending', 'suspended', 'cancelled', 'expired']) assert.equal(subscriptionState(sub({ status }), NOW).status, status);
  assert.deepEqual(subscriptionState(sub(), NOW), { status: 'running', daysLeft: 30 });
  assert.deepEqual(subscriptionState(sub({ endsAt: NOW + 7 * DAY_MS }), NOW), { status: 'ending', daysLeft: 7 });
  assert.deepEqual(subscriptionState(sub({ startsAt: NOW + DAY_MS }), NOW), { status: 'scheduled', daysLeft: 30 });
  assert.deepEqual(subscriptionState(sub({ endsAt: NOW }), NOW), { status: 'expired', daysLeft: 0 }); // before the job writes it
  assert.equal(isRunning(sub(), NOW), true);
  assert.equal(isRunning(sub({ startsAt: NOW + 1 }), NOW), false);
  assert.equal(isRunning(sub({ status: 'suspended' }), NOW), false);
  const later = sub({ id: 'next', startsAt: NOW + 30 * DAY_MS, endsAt: NOW + 150 * DAY_MS });
  assert.equal(runningOf([later, sub({ id: 'now' })], NOW).id, 'now');
  assert.equal(runningOf([later], NOW), null);
  assert.equal(overlaps(sub(), later), false);
  assert.equal(overlaps(sub(), sub({ startsAt: NOW })), true);
});

test('PEER-73: a pool never shows fewer than 0 words left', () => {
  assert.deepEqual(poolOf({ wordsTotal: 10_000, wordsUsed: 7_000, wordsReserved: 1_000 }), { total: 10_000, used: 7_000, reserved: 1_000, left: 2_000, share: 0.7 });
  assert.equal(poolOf({ wordsTotal: 1_000, wordsUsed: 1_200 }).left, 0);
  assert.equal(poolOf({ wordsTotal: 1_000, wordsUsed: 1_200 }).share, 1);
  assert.deepEqual(poolOf(null), { total: 0, used: 0, reserved: 0, left: 0, share: 0 });
});

test('toMillis reads Firestore Timestamps, dates, numbers and ISO strings', () => {
  assert.equal(toMillis({ toMillis: () => 5 }), 5);
  assert.equal(toMillis({ seconds: 2, nanoseconds: 0 }), 2000);
  assert.equal(toMillis(new Date(7)), 7);
  assert.equal(toMillis('1970-01-01T00:00:01Z'), 1000);
  assert.equal(toMillis(null), null);
  assert.equal(toMillis('not a date'), null);
});

test('domains: normalize and match the exact college domain only', () => {
  assert.equal(normalizeDomain(' @CST.edu.bt '), 'cst.edu.bt');
  assert.equal(normalizeDomain('not a domain'), '');
  assert.equal(emailMatchesDomain('a.b@cst.edu.bt', 'cst.edu.bt'), true);
  assert.equal(emailMatchesDomain('a@CST.EDU.BT', '@cst.edu.bt'), true);
  assert.equal(emailMatchesDomain('a@evilcst.edu.bt', 'cst.edu.bt'), false);
  assert.equal(emailMatchesDomain('a@cst.edu.bt.evil.com', 'cst.edu.bt'), false);
  assert.equal(emailMatchesDomain('a@cst.edu.bt', ''), false);
});

test('monthsBetween lists both ends, across a new year', () => {
  assert.deepEqual(monthsBetween('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(monthsBetween('2026-11', '2026-11'), ['2026-11']);
  assert.deepEqual(monthsBetween('2026-11', '2026-10'), []);
});

test('monthKey uses UTC', () => {
  assert.equal(monthKey(Date.UTC(2026, 0, 31, 23, 59)), '2026-01');
  assert.equal(monthKey(NOW), '2026-11');
});

test('lastMonths covers whole months with no gaps, across a new year', () => {
  const months = lastMonths({ count: 3, now: Date.UTC(2027, 0, 31, 23) });
  assert.deepEqual(months.map((m) => m.month), ['2026-11', '2026-12', '2027-01']);
  assert.equal(months[0].end, months[1].start);
  assert.equal(months[2].start, Date.UTC(2027, 0, 1));
  assert.equal(months[2].end, Date.UTC(2027, 1, 1));
});

test('toCsv quotes commas and quotes and defuses spreadsheet formulas', () => {
  const csv = toCsv([{ a: 'x,y', b: 'say "hi"' }, { a: '=SUM(A1)', b: 3 }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
  assert.equal(csv, 'A,B\r\n"x,y","say ""hi"""\r\n\'=SUM(A1),3\r\n');
});

test('limits warn from 80% and at the limit; no limit means no warning', () => {
  assert.deepEqual([79, 80, 99, 100, 120].map((used) => limitLevel(used, 100)), [null, 'near', 'near', 'full', 'full']);
  assert.equal(limitLevel(5, 0), null);
});

