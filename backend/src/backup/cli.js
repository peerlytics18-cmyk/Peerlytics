// PEER-53: make or open an encrypted backup. See docs/backups.md.
//   node src/backup/cli.js export <out.plbk>                      (FIREBASE_SERVICE_ACCOUNT set)
//   node src/backup/cli.js read <in.plbk> <private-key.pem> [out.jsonl]   (decrypt only, no database)
//   node src/backup/cli.js restore <in.plbk> <private-key.pem> [--write]  (dry run without --write)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { decryptBackup, encryptBackup } from './crypt.js';
import { dumpAll, restoreAll } from './dump.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const [cmd, file, keyFile, extra] = process.argv.slice(2);

function clients() {
  const c = getAdmin();
  if (!c) throw new Error('No Firebase Admin credentials (FIREBASE_SERVICE_ACCOUNT).');
  return c;
}

async function main() {
  if (cmd === 'export' && file) {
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
    console.error('Usage: cli.js export <out> | read <in> <key> [out] | restore <in> <key> [--write]');
    process.exitCode = 2;
  }
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; });
