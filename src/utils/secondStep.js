// PEER-45: the second step of signing in: a 6-digit code from an authenticator app. Free of
// Firebase imports so it can be tested; src/firebase/twoStep.js passes the real calls in.
export const MAX_CODES = 5;

/** "123 456" -> "123456", or null when it is not a 6-digit code. */
export function cleanCode(value) {
  const code = String(value ?? '').replace(/\s+/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}

const WRONG_CODE = new Set(['auth/invalid-verification-code', 'auth/code-expired', 'auth/missing-code']);

/**
 * Run `action`; when Firebase asks for the second step, ask for a code until one is right.
 *   askCode(message)          resolves to what was typed; rejects when the person gives up
 *   answer(error, code)       finishes the sign-in with that code
 */
export async function withSecondStep(action, { askCode, answer }) {
  let challenge;
  try {
    return await action();
  } catch (err) {
    if (err?.code !== 'auth/multi-factor-auth-required' || !askCode) throw err;
    challenge = err;
  }
  let message = '';
  for (let i = 0; i < MAX_CODES; i += 1) {
    const code = cleanCode(await askCode(message));
    if (!code) {
      message = 'Type the 6 digits from your app.';
      continue;
    }
    try {
      return await answer(challenge, code);
    } catch (err) {
      if (!WRONG_CODE.has(err?.code)) throw err;
      message = 'That code is not right. Wait for the next one and try again.';
    }
  }
  throw Object.assign(new Error('Too many wrong codes. Start again.'), { code: 'two-step/too-many' });
}

/** What to say when a two-step action fails. */
export function twoStepMessage(error) {
  const byCode = {
    'auth/invalid-verification-code': 'That code is not right. Wait for the next one and try again.',
    'auth/operation-not-allowed': 'Two-step sign-in is not set up for Peerlytics yet.',
    'auth/unverified-email': 'Verify your email address first.',
    'auth/requires-recent-login': 'Type your password again, then try once more.',
    'auth/totp-challenge-timeout': 'That took too long. Start again.',
    'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.',
    'auth/wrong-password': 'Your password is not right.',
    'auth/invalid-credential': 'Your password is not right.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
    'two-step/cancelled': '',
  };
  return error?.code in byCode ? byCode[error.code] : error?.message || 'Something went wrong. Please try again.';
}
