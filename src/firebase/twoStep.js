// PEER-45: two-step sign-in with an authenticator app (TOTP), kept and checked by Firebase Auth.
// The project needs Identity Platform and backend/src/auth/two-step.js enable (docs/firebase-setup.md).
import { getMultiFactorResolver, multiFactor, TotpMultiFactorGenerator } from 'firebase/auth';
import { getFirebaseAuth } from './config';
import { withSecondStep } from '../utils/secondStep';

/** Run a sign-in or password check; askCode(message) is called when the account has a second step. */
export const signInWithSecondStep = (action, askCode) =>
  withSecondStep(action, {
    askCode,
    answer: (err, code) => {
      const resolver = getMultiFactorResolver(getFirebaseAuth(), err);
      const hint = resolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
      if (!hint) throw new Error('This account uses a second step Peerlytics does not support. Ask a Peerlytics admin.');
      return resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code));
    },
  });

const me = () => {
  const user = getFirebaseAuth()?.currentUser;
  if (!user) throw new Error('Please sign in first.');
  return user;
};
const factorOf = (user) => multiFactor(user).enrolledFactors.find((f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID) || null;

/** When two-step sign-in was turned on ({ since }), or null when it is off. */
export function twoStepStatus() {
  const user = getFirebaseAuth()?.currentUser;
  const factor = user && factorOf(user);
  return factor ? { since: factor.enrollmentTime || null } : null;
}

/** A new secret to add to the app. Nothing changes on the account until confirmTwoStep. */
export async function beginTwoStep() {
  const user = me();
  const secret = await TotpMultiFactorGenerator.generateSecret(await multiFactor(user).getSession());
  return { secret, key: secret.secretKey, url: secret.generateQrCodeUrl(user.email || 'account', 'Peerlytics') };
}

export const confirmTwoStep = (secret, code) =>
  multiFactor(me()).enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret, code), 'Authenticator app');

export async function endTwoStep() {
  const user = me();
  const factor = factorOf(user);
  if (factor) await multiFactor(user).unenroll(factor);
}
