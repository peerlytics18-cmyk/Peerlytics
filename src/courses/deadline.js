// Assignment deadlines typed as dd/mm/yyyy plus a 24-hour hh:mm time, in the user's time zone.
// Display uses formatDate / formatDateTime from utils/workspaceHelpers (also dd/mm/yyyy).
const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** "dd/mm/yyyy" -> local midnight Date, or null for malformed or impossible dates (31/02). */
export function parseDate(text) {
  const m = DATE_RE.exec(String(text ?? '').trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

/**
 * Date and time text -> { deadline, error }. deadline is a Date in the future, or null;
 * error is a string key in ./strings.js.
 */
export function buildDeadline(dateText, timeText, now = Date.now()) {
  const day = parseDate(dateText);
  if (!day) return { deadline: null, error: 'dateInvalid' };
  const t = TIME_RE.exec(String(timeText ?? '').trim());
  if (!t) return { deadline: null, error: 'timeInvalid' };
  const deadline = new Date(day);
  deadline.setHours(Number(t[1]), Number(t[2]), 0, 0);
  if (deadline.getTime() <= now) return { deadline: null, error: 'deadlinePast' };
  return { deadline, error: null };
}

// PEER-43: the workspace deadline fields use the same dd/mm/yyyy and hh:mm pickers as assignments
// and keep their old value shape, "yyyy-mm-ddThh:mm" in local time (a datetime-local value).
const pad = (n) => String(n).padStart(2, '0');

/** "yyyy-mm-ddThh:mm" (or "yyyy-mm-dd") -> { date: "dd/mm/yyyy", time: "hh:mm" }, empty when unset. */
export function splitLocalValue(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(value ?? ''));
  if (!m) return { date: '', time: '' };
  return { date: `${m[3]}/${m[2]}/${m[1]}`, time: m[4] ? `${m[4]}:${m[5]}` : '' };
}

/**
 * Date and time text -> "yyyy-mm-ddThh:mm", "" when both are empty, or null when they don't
 * make a date (the caller says so instead of saving no deadline). A date without a time is
 * due at 23:59 that day. Past dates are allowed here; the server decides.
 */
export function joinLocalValue(dateText, timeText) {
  const date = String(dateText ?? '').trim();
  const time = String(timeText ?? '').trim();
  if (!date && !time) return '';
  const day = parseDate(date);
  const t = TIME_RE.exec(time || '23:59');
  if (!day || !t) return null;
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T${pad(Number(t[1]))}:${t[2]}`;
}
