// PEER-57: the monthly backup check (.github/workflows/backup-check.yml, docs/backups.md). A fresh
// dump of the live data is restored into the emulators and read back; this compares the two.
// The private key never leaves the owner's machine, so the check can't open a stored backup: it
// proves that what the nightly job saves can be written back and comes back unchanged.
import crypto from 'node:crypto';
import { decryptBackup, encryptBackup } from './crypt.js';
import { dumpAll, restoreAll } from './dump.js';

/** JSON with object keys sorted, so the same document compares equal whatever the field order. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function rowsOf(text) {
  const rows = new Map();
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (row.path) rows.set(`doc:${row.path}`, { kind: 'doc', top: row.path.split('/')[0], value: canonical(row.data) });
    else if (row.account) rows.set(`account:${row.account.uid}`, { kind: 'account', top: 'accounts', value: canonical(row.account) });
  }
  return rows;
}

/**
 * Compare a dump with the dump read back after restoring it.
 * Returns { same, docs, accounts, missing, extra, changed, where }: counts only, and `where`
 * names only the top-level collections that differ, because the repository's logs are public.
 */
export function compareDumps(before, after) {
  const a = rowsOf(before);
  const b = rowsOf(after);
  let missing = 0;
  let extra = 0;
  let changed = 0;
  const where = new Set();
  for (const [key, row] of a) {
    const back = b.get(key);
    if (!back) {
      missing += 1;
      where.add(row.top);
    } else if (back.value !== row.value) {
      changed += 1;
      where.add(row.top);
    }
  }
  for (const [key, row] of b) {
    if (!a.has(key)) {
      extra += 1;
      where.add(row.top);
    }
  }
  const count = (kind) => [...a.values()].filter((r) => r.kind === kind).length;
  return { same: missing + extra + changed === 0, docs: count('doc'), accounts: count('account'), missing, extra, changed, where: [...where].sort() };
}

/** The one line the workflow prints. */
export function checkSummary(result, cryptoOk) {
  if (result.same && cryptoOk) {
    return `Backup check passed: ${result.docs} documents and ${result.accounts} accounts were restored and read back unchanged, and encryption opened again with a test key.`;
  }
  const parts = [];
  if (!result.same) parts.push(`${result.missing} missing, ${result.extra} extra, ${result.changed} changed (in ${result.where.join(', ') || 'nothing named'})`);
  if (!cryptoOk) parts.push('the encrypted copy did not open again with the test key');
  return `Backup check FAILED: ${parts.join('; ')}.`;
}

/**
 * Write `liveText` (a dump of the live data, read first) into `copy`, dump `copy` and compare; and
 * check that the same encryption opens again with a test key pair. `copy` must be the emulators:
 * the caller makes sure. Returns { result, cryptoOk, summary }.
 */
export async function runCheck({ liveText, copy, publicKeyPem, testKeyBits = 4096 }) {
  const before = { text: liveText };
  await restoreAll(copy, before.text, { write: true });
  const after = await dumpAll(copy);
  const result = compareDumps(before.text, after.text);
  encryptBackup(before.text, publicKeyPem); // the committed key still encrypts
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: testKeyBits, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  let cryptoOk;
  try {
    cryptoOk = decryptBackup(encryptBackup(before.text, pair.publicKey), pair.privateKey) === before.text;
  } catch {
    cryptoOk = false;
  }
  return { result, cryptoOk, summary: checkSummary(result, cryptoOk) };
}
