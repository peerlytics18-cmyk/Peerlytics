// PEER-45: two-step sign-in with an authenticator app (TOTP), from the server's command line.
//   node backend/src/auth/two-step.js enable        allow it for this Firebase project (once; the
//                                                   project must be upgraded to Identity Platform)
//   node backend/src/auth/two-step.js reset <uid>   turn it off for someone who lost their phone
// A super admin resets other people in Users; this is for super admins themselves.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { getAdmin } from './firebaseAdmin.js';

export async function enableTwoStep(auth) {
  await auth.projectConfigManager().updateProjectConfig({
    multiFactorConfig: { providerConfigs: [{ state: 'ENABLED', totpProviderConfig: { adjacentIntervals: 1 } }] },
  });
}

/** Remove every second step; their sessions end. False when they had none. */
export async function resetTwoStep(auth, uid) {
  const record = await auth.getUser(uid);
  if (!record.multiFactor?.enrolledFactors?.length) return false;
  await auth.updateUser(uid, { multiFactor: { enrolledFactors: null } });
  await auth.revokeRefreshTokens(uid);
  return true;
}

async function main([command, uid]) {
  dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.env') });
  const clients = getAdmin();
  if (!clients) throw new Error('Set FIREBASE_SERVICE_ACCOUNT in .env first (docs/firebase-setup.md).');
  if (command === 'enable') {
    await enableTwoStep(clients.auth);
    console.log('Two-step sign-in is allowed for this project. Now set the mfa_enabled flag to true in Remote Config (Client tab).');
  } else if (command === 'reset' && uid) {
    console.log((await resetTwoStep(clients.auth, uid)) ? 'Two-step sign-in is off for that account.' : 'That account does not use two-step sign-in.');
  } else {
    throw new Error('Use: two-step.js enable | two-step.js reset <uid>');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(() => process.exit(0), (err) => {
    console.error(err.code || '', err.message);
    process.exit(1);
  });
}
