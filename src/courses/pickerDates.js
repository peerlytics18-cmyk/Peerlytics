// Date and time helpers for the deadline picker (DeadlinePicker.jsx). The picker fills the same
// dd/mm/yyyy and hh:mm text a lecturer can still type, so deadline.js stays the only check.
import { parseDate } from './deadline.js';

const pad = (n) => String(n).padStart(2, '0');

/** A Date -> "dd/mm/yyyy". */
export const dayText = (date) => `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;

/** Local midnight of the day `now` falls on. */
export const startOfDay = (now = Date.now()) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
};

export const sameDay = (a, b) => Boolean(a && b) && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** True for days before today: a deadline can't be set there. */
export const isPastDay = (date, now = Date.now()) => date.getTime() < startOfDay(now).getTime();

/**
 * The days to show for one month, as 6 weeks of 7 days starting on Monday, so the grid
 * never changes height. Days from the months around it have inMonth: false.
 * @returns {{ date: Date, inMonth: boolean }[][]}
 */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const back = (first.getDay() + 6) % 7; // Monday = 0
  const weeks = [];
  for (let w = 0; w < 6; w += 1) {
    const week = [];
    for (let d = 0; d < 7; d += 1) {
      const date = new Date(year, month, 1 - back + w * 7 + d);
      week.push({ date, inMonth: date.getMonth() === month });
    }
    weeks.push(week);
  }
  return weeks;
}

/** Move a { year, month } by `delta` months. */
export function shiftMonth({ year, month }, delta) {
  const d = new Date(year, month + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/** The month the calendar opens on: the typed date's month if it is a real date, otherwise this month. */
export function openingMonth(text, now = Date.now()) {
  const d = parseDate(text) || new Date(now);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/** "hh:mm" -> { hour, minute } numbers, or null. */
export function parseTime(text) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(text ?? '').trim());
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : null;
}

export const timeText = (hour, minute) => `${pad(hour)}:${pad(minute)}`;

export const HOURS = Array.from({ length: 24 }, (_, h) => h);
export const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
/** Common deadline times, offered as one-click choices. */
export const TIME_PRESETS = ['09:00', '12:00', '17:00', '23:59'];

/** Month and weekday names in the user's language, falling back to English. */
export function calendarNames(language = 'en') {
  const locale = language === 'dz' ? ['dz-BT', 'en-GB'] : ['en-GB'];
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const longDay = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  // 6 Jan 2025 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) => weekday.format(new Date(2025, 0, 6 + i)));
  return { monthTitle: (y, m) => month.format(new Date(y, m, 1)), weekdays, dayLabel: (d) => longDay.format(d) };
}
