import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeadline } from './deadline.js';
import {
  HOURS, MINUTES, TIME_PRESETS, calendarNames, dayText, isPastDay, monthGrid, openingMonth,
  parseTime, sameDay, shiftMonth, timeText,
} from './pickerDates.js';

const NOW = new Date(2026, 11, 13, 14, 30).getTime(); // Sunday 13 Dec 2026, 14:30

test('a picked day fills dd/mm/yyyy, which the deadline check accepts', () => {
  const picked = new Date(2027, 0, 5);
  assert.equal(dayText(picked), '05/01/2027');
  const { deadline, error } = buildDeadline(dayText(picked), timeText(17, 0), NOW);
  assert.equal(error, null);
  assert.equal(deadline.getTime(), new Date(2027, 0, 5, 17, 0).getTime());
});

test('days before today cannot be picked; today and later can', () => {
  assert.equal(isPastDay(new Date(2026, 11, 12), NOW), true);
  assert.equal(isPastDay(new Date(2026, 11, 13), NOW), false, 'today, a later time is still fine');
  assert.equal(isPastDay(new Date(2026, 11, 14), NOW), false);
});

test('the month grid is 6 Monday-first weeks with the whole month in order', () => {
  const weeks = monthGrid(2026, 11); // December 2026 starts on a Tuesday
  assert.equal(weeks.length, 6);
  assert.ok(weeks.every((w) => w.length === 7));
  const days = weeks.flat();
  assert.equal(days[0].date.getDay(), 1, 'starts on Monday');
  assert.equal(dayText(days[0].date), '30/11/2026');
  assert.equal(days[0].inMonth, false);
  const inMonth = days.filter((d) => d.inMonth).map((d) => d.date.getDate());
  assert.deepEqual(inMonth, Array.from({ length: 31 }, (_, i) => i + 1));
  // A leap February.
  assert.equal(monthGrid(2028, 1).flat().filter((d) => d.inMonth).length, 29);
});

test('months move across years, and the calendar opens on the typed month', () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth({ year: 2027, month: 0 }, -1), { year: 2026, month: 11 });
  assert.deepEqual(openingMonth('20/03/2027', NOW), { year: 2027, month: 2 });
  assert.deepEqual(openingMonth('31/02/2027', NOW), { year: 2026, month: 11 }, 'an impossible date opens on this month');
  assert.deepEqual(openingMonth('', NOW), { year: 2026, month: 11 });
});

test('times: parsing, filling hh:mm, and the choices offered', () => {
  assert.deepEqual(parseTime('9:05'), { hour: 9, minute: 5 });
  assert.deepEqual(parseTime('23:59'), { hour: 23, minute: 59 });
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('7pm'), null);
  assert.equal(timeText(9, 5), '09:05');
  assert.equal(HOURS.length, 24);
  assert.deepEqual(MINUTES.slice(0, 3), [0, 5, 10]);
  for (const p of TIME_PRESETS) assert.equal(buildDeadline('14/12/2026', p, NOW).error, null, p);
});

test('sameDay ignores the time of day and copes with a missing date', () => {
  assert.equal(sameDay(new Date(2026, 0, 1, 8), new Date(2026, 0, 1, 23)), true);
  assert.equal(sameDay(new Date(2026, 0, 1), null), false);
});

test('month and weekday names come in the chosen language, Monday first', () => {
  const en = calendarNames('en');
  assert.equal(en.monthTitle(2026, 11), 'December 2026');
  assert.equal(en.weekdays.length, 7);
  assert.equal(en.weekdays[0], 'Mon');
  const dz = calendarNames('dz');
  assert.equal(dz.weekdays.length, 7);
  assert.ok(dz.monthTitle(2026, 11).length > 0);
});
