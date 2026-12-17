// Sign-up, email verification and change-password rules. Pure, for node --test.
import { MIN_PASSWORD_LENGTH } from './passwordReset.js';
import { triesLeftText } from './tryLimit.js';

export { MIN_PASSWORD_LENGTH };

const COMMON = new Set(['password', 'password1', '12345678', '123456789', 'qwerty123', 'peerlytics', '11111111', 'abc12345', 'iloveyou']);

/**
 * How strong a password looks: { score 0-4, label, tip }. A guide only; Firebase's own rule is
 * 6+ characters (MIN_PASSWORD_LENGTH), which the forms enforce.
 */
export function passwordStrength(password = '') {
  if (!password) return { score: 0, label: '', tip: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  if (password.length < MIN_PASSWORD_LENGTH) return { score: 0, label: 'Too short', tip: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  if (COMMON.has(password.toLowerCase())) return { score: 0, label: 'Too common', tip: 'This password is easy to guess. Choose another.' };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  let score = 1;
  if (password.length >= 8 && kinds >= 2) score = 2;
  if (password.length >= 10 && kinds >= 3) score = 3;
  if (password.length >= 12 && kinds >= 3) score = 4;
  if (/^(.)\1+$/.test(password)) score = 1;
  const labels = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
  const tip = score >= 3 ? '' : 'Longer is better: mix upper and lower case, numbers and symbols.';
  return { score, label: labels[score], tip };
}

/** { field: message } for the sign-up form; {} when it can be sent. */
export function signupErrors({ name, email, password, confirm }) {
  const e = {};
  if (!String(name || '').trim()) e.name = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())) e.email = 'Enter a valid email address.';
  if (!password || password.length < MIN_PASSWORD_LENGTH) e.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  else if (passwordStrength(password).label === 'Too common') e.password = 'This password is easy to guess. Choose another.';
  if (password && confirm !== password) e.confirm = 'The two passwords do not match.';
  return e;
}

/**
 * Email/password accounts must verify their address before using the app. Google accounts
 * are verified by Google. Admins are appointed by hand, so they are never held here.
 */
export function needsEmailVerification(user) {
  if (!user || !user.hasPassword || user.emailVerified) return false;
  return user.role !== 'superAdmin' && user.role !== 'collegeAdmin';
}

/** Seconds left before "Resend email" may be pressed again. */
export function resendWaitSeconds(lastSentAt, now = Date.now(), cooldownMs = 60_000) {
  if (!lastSentAt) return 0;
  return Math.max(0, Math.ceil((lastSentAt + cooldownMs - now) / 1000));
}

/** Errors for "Change password" (signed in). */
export function changePasswordErrors({ current, next, confirm }) {
  const e = {};
  if (!current) e.current = 'Enter your current password.';
  if (!next || next.length < MIN_PASSWORD_LENGTH) e.next = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  else if (next === current) e.next = 'Choose a password different from the current one.';
  if (next && confirm !== next) e.confirm = 'The two passwords do not match.';
  return e;
}

/** PEER-42: what to say when deleting your own account fails. */
export function deleteAccountMessage(error) {
  const byCode = {
    HAND_OVER_REQUIRED: 'You own classes or modules. Ask your institution admin to delete your account, so they can choose who takes them over.',
    RECENT_SIGN_IN_REQUIRED: 'Type your password again, then try once more.',
    ADMIN_SELF_DELETE: 'An administrator account is deleted by another administrator.',
    'auth/popup-closed-by-user': 'Google sign-in was closed. Your account was not deleted.',
  };
  return byCode[error?.code] || mapChangePasswordError(error);
}

/** PEER-42: the checks before deleting your own account. */
export function deleteAccountErrors({ password, confirm, hasPassword }) {
  const e = {};
  if (hasPassword && !String(password || '')) e.password = 'Type your password.';
  if (String(confirm || '').trim() !== 'DELETE') e.confirm = 'Type DELETE in capital letters.';
  return e;
}

export function mapChangePasswordError(error) {
  const code = error?.code || '';
  const messages = {
    'auth/wrong-password': 'Your current password is not right.',
    'auth/invalid-credential': 'Your current password is not right.',
    'auth/weak-password': `Password is too weak. Use at least ${MIN_PASSWORD_LENGTH} characters.`,
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
    'auth/requires-recent-login': 'For your safety, sign out and sign in again, then change your password.',
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
  };
  if (code === 'two-step/cancelled') return '';
  if (messages[code]) return messages[code] + triesLeftText(error);
  return error?.message || 'Something went wrong. Please try again.';
}
