// PEER-45: after five wrong passwords (or codes) this browser waits 15 minutes before it tries
// that account again. It stops guessing at the keyboard and says how long is left. Firebase
// keeps its own limit on the server for every browser (auth/too-many-requests); a person who
// clears this browser's storage still meets that one.
export const MAX_TRIES = 5;
export const WAIT_MS = 15 * 60_000;

const WRONG = new Set([
  'auth/wrong-password',
  'auth/invalid-credential',
  'auth/invalid-login-credentials',
  'auth/user-not-found',
  'two-step/too-many',
]);

const browserStore = () => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};
const keyOf = (who) => `peerlytics-tries:${String(who).trim().toLowerCase()}`;

function read(store, who, now) {
  try {
    const t = JSON.parse(store?.getItem(keyOf(who)) || 'null');
    if (t && Number.isFinite(t.last) && Number.isInteger(t.count) && now - t.last < WAIT_MS && t.last <= now) return t;
  } catch { /* unreadable: start again */ }
  return { count: 0, last: 0 };
}

const limitError = (msLeft) => {
  const minutes = Math.max(1, Math.ceil(msLeft / 60_000));
  return Object.assign(new Error(`Too many wrong tries. Wait ${minutes} minute${minutes === 1 ? '' : 's'}, or reset your password.`), { code: 'tries/wait' });
};

/** Run a sign-in or password check for `who`, counting wrong answers; a right one clears them. */
export async function withTryLimit(who, action, { store = browserStore(), now = Date.now } = {}) {
  const before = read(store, who, now());
  if (before.count >= MAX_TRIES) throw limitError(before.last + WAIT_MS - now());
  try {
    const result = await action();
    try { store?.removeItem(keyOf(who)); } catch { /* private mode */ }
    return result;
  } catch (err) {
    if (!WRONG.has(err?.code)) throw err;
    const count = read(store, who, now()).count + 1;
    try { store?.setItem(keyOf(who), JSON.stringify({ count, last: now() })); } catch { /* private mode */ }
    if (count >= MAX_TRIES) throw limitError(WAIT_MS);
    throw Object.assign(err, { triesLeft: MAX_TRIES - count });
  }
}

/** " 2 tries left." once someone is close to the limit; '' before that. */
export const triesLeftText = (err) => (err?.triesLeft > 0 && err.triesLeft <= 2 ? ` ${err.triesLeft} ${err.triesLeft === 1 ? 'try' : 'tries'} left.` : '');
