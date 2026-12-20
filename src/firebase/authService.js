import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  applyActionCode,
  sendEmailVerification,
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
} from 'firebase/auth';
import { getFirebaseAuth } from './config';
// PEER-56: loaded when first needed, so the sign-in page doesn't download Firestore.
const profiles = () => import('./firestoreService');
const getUserProfile = async (uid) => (await profiles()).getUserProfile(uid);
const createUserProfile = async (data) => (await profiles()).createUserProfile(data);
import { acceptInvite, requestResetEmail, requestVerifyEmail, setupAccount } from '../services/api';
import { buildSessionUser } from '../utils/authRole';
import { withTryLimit } from '../utils/tryLimit';
import { signInWithSecondStep } from './twoStep';

function auth() {
  const a = getFirebaseAuth();
  if (!a) throw new Error('Firebase is not configured. Add VITE_FIREBASE_* to your .env file.');
  return a;
}

/**
 * The signed-in user as the app sees it. The role comes from the ID token's custom claim
 * (docs/auth-contract.md); role null means the account is not set up yet (AccountSetup.jsx).
 */
export async function loadSessionUser(fbUser, { forceRefresh = false } = {}) {
  const [{ claims }, profile] = await Promise.all([
    fbUser.getIdTokenResult(forceRefresh),
    getUserProfile(fbUser.uid),
  ]);
  return buildSessionUser({ fbUser, claims, profile });
}

/** Run a backend call that changes this user's role, then refresh the token so it carries it. */
async function changeRole(action) {
  const fbUser = auth().currentUser;
  if (!fbUser) throw new Error('Please sign in first.');
  await action();
  return loadSessionUser(fbUser, { forceRefresh: true });
}

/** Give a new account its role. The server decides: invited lecturer, or a free account. */
export const setUpAccount = () => changeRole(setupAccount);

/** Say yes to a college admin's invitation and become a lecturer there. */
export const acceptLecturerInvite = () => changeRole(acceptInvite);

/** Where the verification link returns to: this site's dashboard. */
function verifyContinueUrl() {
  if (typeof window === 'undefined') return null;
  const base = import.meta.env?.BASE_URL || '/';
  return `${window.location.origin}${base}dashboard`;
}

/** When the last verification email went out (VerifyEmail's resend cooldown). */
export const VERIFY_SENT_KEY = 'peerlytics.verifySentAt';

function markVerificationSent() {
  try { sessionStorage.setItem(VERIFY_SENT_KEY, String(Date.now())); } catch { /* no storage */ }
}

/**
 * PEER-67: ask our server to send one of its branded emails. True when it did; false (or the
 * server unreachable) means Firebase sends its own plain email instead. A 429 is passed on.
 */
async function sentByUs(ask) {
  try {
    return (await ask())?.handled === true;
  } catch (err) {
    if (err?.status === 429) throw Object.assign(new Error('Too many emails asked for. Wait a few minutes and try again.'), { code: 'auth/too-many-requests' });
    return false;
  }
}

/** Send (or resend) the "verify your email" message to the signed-in user. */
export async function resendVerificationEmail() {
  const fbUser = auth().currentUser;
  if (!fbUser) throw new Error('Please sign in first.');
  const url = verifyContinueUrl();
  if (await sentByUs(() => requestVerifyEmail(url || undefined))) {
    markVerificationSent();
    return;
  }
  try {
    await sendEmailVerification(fbUser, url ? { url } : undefined);
  } catch (err) {
    // The site's address is not in Firebase's authorized domains: send without the return link.
    if (url && (err?.code === 'auth/unauthorized-continue-uri' || err?.code === 'auth/invalid-continue-uri')) {
      await sendEmailVerification(fbUser);
      markVerificationSent();
      return;
    }
    throw err;
  }
  markVerificationSent();
}

/**
 * After the user clicked the link: reload the account and refresh the token, which now says
 * email_verified. A new account is then set up by AccountSetup.jsx. Returns the session user; emailVerified stays false while the link is not yet clicked.
 */
export async function confirmEmailVerified() {
  const fbUser = auth().currentUser;
  if (!fbUser) throw new Error('Please sign in first.');
  await fbUser.reload();
  const current = auth().currentUser || fbUser;
  if (!current.emailVerified) return loadSessionUser(current);
  return loadSessionUser(current, { forceRefresh: true });
}

/**
 * Apply the code from a verification email opened on this site (Firebase sends all its email
 * links to one action URL). Returns the refreshed session user when someone is signed in here.
 */
export async function applyVerificationCode(oobCode) {
  await applyActionCode(auth(), oobCode);
  return auth().currentUser ? confirmEmailVerified() : null;
}

/**
 * Check that the person at the keyboard is the account's owner: their password, or Google for an
 * account without one, and then the code when two-step sign-in is on (askCode, utils/secondStep.js).
 */
export async function reauthenticate(password, askCode) {
  const fbUser = auth().currentUser;
  if (!fbUser?.email) throw new Error('Please sign in first.');
  await withTryLimit(fbUser.email, () =>
    signInWithSecondStep(
      () => (password
        ? reauthenticateWithCredential(fbUser, EmailAuthProvider.credential(fbUser.email, password))
        : reauthenticateWithPopup(fbUser, new GoogleAuthProvider())),
      askCode
    )
  );
  return auth().currentUser || fbUser;
}

/** Change the password of a signed-in email/password account. Other devices must sign in again. */
export async function changePassword(currentPassword, newPassword, askCode) {
  const fbUser = await reauthenticate(currentPassword, askCode);
  await updatePassword(fbUser, newPassword);
}

/**
 * PEER-42: delete your own account. The password (or, for a Google account, Google) is checked
 * again first, since the server asks for a sign-in from the last few minutes; then the backend
 * deletes the account and this browser signs out.
 */
export async function deleteMyAccount(password, remove, askCode) {
  const fbUser = await reauthenticate(password, askCode);
  await fbUser.getIdToken(true);
  await remove();
  await signOut(auth()).catch(() => {});
}

export async function signUp({ email, password, name }) {
  const authClient = auth();
  const credential = await createUserWithEmailAndPassword(authClient, email.trim(), password);
  const uid = credential.user.uid;
  const displayName = name.trim() || email.split('@')[0];

  // The profile has no role field: only the backend writes it (firestore.rules).
  await createUserProfile({
    uid,
    email: email.trim().toLowerCase(),
    name: displayName,
  });

  const profile = await getUserProfile(uid);
  if (!profile) {
    throw new Error('Account created but profile could not be loaded. Check Firestore rules.');
  }
  try {
    await resendVerificationEmail();
  } catch {
    // The verification screen has a "Resend email" button.
  }
  // No role yet: the server gives one after the address is verified (AccountSetup.jsx).
  return loadSessionUser(credential.user);
}

/** askCode(message) is called when the account has two-step sign-in on (PEER-45). */
export async function signIn(email, password, askCode) {
  const credential = await withTryLimit(email, () =>
    signInWithSecondStep(() => signInWithEmailAndPassword(auth(), email.trim(), password), askCode)
  );
  const profile = await getUserProfile(credential.user.uid);
  if (!profile) {
    throw new Error(
      'Signed in to Firebase but no user profile was found. Please sign up again or contact support.'
    );
  }
  return loadSessionUser(credential.user);
}

/**
 * Google sign-in (Firebase Auth's OpenID Connect provider). A first-time Google user gets a
 * profile without a role, and AccountSetup.jsx gets them one.
 */
export async function signInWithGoogle(askCode) {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const { user } = await signInWithSecondStep(() => signInWithPopup(auth(), provider), askCode);
  if (!(await getUserProfile(user.uid))) {
    await createUserProfile({
      uid: user.uid,
      email: (user.email || '').toLowerCase(),
      name: user.displayName || user.email?.split('@')[0] || 'User',
      classSection: '',
    });
  }
  return loadSessionUser(user);
}

/**
 * Send the password reset email: ours (PEER-67), else Firebase's. Unknown addresses look the same as known ones to the
 * caller (the page shows one neutral message). The link returns to this site's /login.
 */
export async function requestPasswordReset(email, continueUrl) {
  const address = email.trim();
  if (await sentByUs(() => requestResetEmail(address, continueUrl || undefined))) return;
  try {
    await sendPasswordResetEmail(auth(), address, continueUrl ? { url: continueUrl } : undefined);
  } catch (err) {
    if (err?.code === 'auth/user-not-found') return;
    // The site's address is not in Firebase's authorized domains: send without the return link.
    if (continueUrl && (err?.code === 'auth/unauthorized-continue-uri' || err?.code === 'auth/invalid-continue-uri')) {
      await sendPasswordResetEmail(auth(), address);
      return;
    }
    throw err;
  }
}

/** The email address a reset link is for; throws when the link is expired or used. */
export async function checkPasswordResetCode(oobCode) {
  return verifyPasswordResetCode(auth(), oobCode);
}

/** Set the new password from a reset link. */
export async function completePasswordReset(oobCode, newPassword) {
  await confirmPasswordReset(auth(), oobCode, newPassword);
}

export async function logOut() {
  await signOut(auth());
}

export function subscribeAuth(callback) {
  return onAuthStateChanged(auth(), callback);
}
