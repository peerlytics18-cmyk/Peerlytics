// PEER-45: people change their own name at most once in 30 days. The server decides
// (backend/src/account/routes.js); the settings screen uses the same sums to say when.
export const NAME_CHANGE_DAYS = 30;
const DAY_MS = 86_400_000;

const toMillis = (value) => {
  if (value == null) return null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  const ms = value instanceof Date ? value.getTime() : Number(value);
  return Number.isFinite(ms) ? ms : null;
};

/** When the name may change again (ms), or null when it may change now. */
export function nextNameChange(changedAt, now = Date.now()) {
  const at = toMillis(changedAt);
  if (at === null) return null;
  const next = at + NAME_CHANGE_DAYS * DAY_MS;
  return next > now ? next : null;
}
