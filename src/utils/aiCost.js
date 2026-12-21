// PEER-74: what the paid AI services cost. Shared by the backend (usage records, the monthly cap)
// and the super admin's AI costs screen. Pure, for node --test.
//
// Prices are what a super admin types in from Pangram's and OpenAI's own price pages; nothing here
// guesses them. Without prices a usage record has no cost (null), and the screen says so.
//
//   aiPricing/current { pangramUsdPer1000Words, openaiInputUsdPer1M, openaiOutputUsdPer1M,
//                       usdToNu, rateOn: 'YYYY-MM-DD', monthlyCapUsd: number | null }

export const CAP_WARNING = 0.8;

/** Whole UTC calendar days since the rate date, or null for a missing/invalid date. */
export function rateAge(rateOn, now = Date.now()) {
  if (typeof rateOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rateOn)) return null;
  const start = Date.parse(`${rateOn}T00:00:00Z`);
  const today = new Date(now);
  if (!Number.isFinite(start) || !Number.isFinite(today.getTime()) || new Date(start).toISOString().slice(0, 10) !== rateOn) return null;
  return Math.floor((Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) - start) / 86400000);
}

const round = (n, places) => {
  const f = 10 ** places;
  return Math.round((Number(n) || 0) * f) / f;
};
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Are the provider prices set (the rate and cap are separate)? */
export const hasPrices = (p) => num(p?.pangramUsdPer1000Words) != null && num(p?.openaiInputUsdPer1M) != null && num(p?.openaiOutputUsdPer1M) != null;

/**
 * The cost of one analysis. `usage`: { pangramWords, openaiInputTokens, openaiOutputTokens }.
 * @returns {{ pangramUsd, openaiUsd, usd, nu, usdToNu, rateOn }} money is null without prices / a rate
 */
export function costOf(usage = {}, pricing = null) {
  const rate = num(pricing?.usdToNu);
  const rateOn = pricing?.rateOn || null;
  if (!hasPrices(pricing)) return { pangramUsd: null, openaiUsd: null, usd: null, nu: null, usdToNu: rate, rateOn };
  const pangramUsd = round(((Number(usage.pangramWords) || 0) / 1000) * pricing.pangramUsdPer1000Words, 6);
  const openaiUsd = round(
    ((Number(usage.openaiInputTokens) || 0) / 1e6) * pricing.openaiInputUsdPer1M + ((Number(usage.openaiOutputTokens) || 0) / 1e6) * pricing.openaiOutputUsdPer1M,
    6
  );
  const usd = round(pangramUsd + openaiUsd, 6);
  return { pangramUsd, openaiUsd, usd, nu: rate == null ? null : round(usd * rate, 2), usdToNu: rate, rateOn };
}

/** Did a service bill anything? (A record is written only then, or when pool words were counted.) */
export const usedAnything = (u = {}) => (Number(u.pangramWords) || 0) + (Number(u.openaiInputTokens) || 0) + (Number(u.openaiOutputTokens) || 0) > 0;

/**
 * The monthly spending cap: none (no cap set), ok, near (80% or more) or reached. A cap of 0
 * stops every paid call.
 */
export function capState(spentUsd, capUsd) {
  const cap = num(capUsd);
  const spent = Math.max(0, Number(spentUsd) || 0);
  if (cap == null) return { level: 'none', share: 0, left: null };
  const share = cap === 0 ? 1 : Math.min(1, spent / cap);
  const level = spent >= cap ? 'reached' : share >= CAP_WARNING ? 'near' : 'ok';
  return { level, share, left: Math.max(0, round(cap - spent, 6)) };
}

/** "US$0.0123" with enough places for small amounts. */
export function formatUsd(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  const places = Math.abs(n) >= 100 ? 2 : Math.abs(n) >= 1 ? 2 : 4;
  return `US$${n.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })}`;
}
