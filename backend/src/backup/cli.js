// PEER-53: make or open an encrypted backup. See docs/backups.md.
//   node src/backup/cli.js export <out.plbk>                      (FIREBASE_SERVICE_ACCOUNT set)
//   node src/backup/cli.js read <in.plbk> <private-key.pem> [out.jsonl]   (decrypt only, no database)
//   node src/backup/cli.js restore <in.plbk> <private-key.pem> [--write]  (dry run without --write)
//   node src/backup/cli.js check     (PEER-57: inside firebase emulators:exec, with FIREBASE_SERVICE_ACCOUNT)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { decryptBackup, encryptBackup } from './crypt.js';
import { dumpAll, restoreAll } from './dump.js';
import { runCheck } from './verify.js';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const here = path.dirname(fileURLToPath(import.meta.url));
const [cmd, file, keyFile, extra] = process.argv.slice(2);

function clients() {
  const c = getAdmin();
  if (!c) throw new Error('No Firebase Admin credentials (FIREBASE_SERVICE_ACCOUNT).');
  return c;
}

/**
 * PEER-57: read the live data (read only), restore it into the emulators, read it back and compare.
 * The emulators' addresses are put aside while the live data is read, so the live project is
 * only read; the copy goes to a separate app with no credentials and a demo- project, which can
 * reach nothing but the emulators. Nothing unencrypted is written to disk or the log.
 */
async function check(env = process.env) {
  const hosts = { FIRESTORE_EMULATOR_HOST: env.FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST: env.FIREBASE_AUTH_EMULATOR_HOST };
  if (!hosts.FIRESTORE_EMULATOR_HOST || !hosts.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Run check inside firebase emulators:exec --only auth,firestore.');
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error('No Firebase Admin credentials (FIREBASE_SERVICE_ACCOUNT).');
  // Auth reads the emulator address on every call, so all of the live data is read before it is back.
  for (const name of Object.keys(hosts)) delete env[name];
  const live = await dumpAll(clients());
  Object.assign(env, hosts);
  const app = initializeApp({ projectId: 'demo-backup-check' }, 'backup-check');
  const copy = { db: getFirestore(app), auth: getAuth(app) };
  const { result, cryptoOk, summary } = await runCheck({ liveText: live.text, copy, publicKeyPem: fs.readFileSync(path.join(here, 'backup-public-key.pem'), 'utf8') });
  console.log(summary);
  if (!result.same || !cryptoOk) process.exitCode = 1;
}

async function main() {
  if (cmd === 'check') {
    await check();
  } else if (cmd === 'export' && file) {
    const { text, docs, accounts } = await dumpAll(clients());
    const pub = fs.readFileSync(path.join(here, 'backup-public-key.pem'), 'utf8');
    fs.writeFileSync(file, encryptBackup(text, pub));
    console.log(`Backed up ${docs} documents and ${accounts} accounts (encrypted).`);
  } else if (cmd === 'read' && file && keyFile) {
    const text = decryptBackup(fs.readFileSync(file), fs.readFileSync(keyFile, 'utf8'));
    if (extra) fs.writeFileSync(extra, text); else process.stdout.write(text);
  } else if (cmd === 'restore' && file && keyFile) {
    const write = extra === '--write';
    const text = decryptBackup(fs.readFileSync(file), fs.readFileSync(keyFile, 'utf8'));
    const { docs, accounts } = await restoreAll(clients(), text, { write });
    console.log(`${write ? 'Restored' : 'Would restore (dry run; add --write)'} ${docs} documents and ${accounts} accounts.`);
  } else {
    console.error('Usage: cli.js export <out> | read <in> <key> [out] | restore <in> <key> [--write] | check');
    process.exitCode = 2;
  }
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; });
