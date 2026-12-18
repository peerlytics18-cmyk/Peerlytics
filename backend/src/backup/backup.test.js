// PEER-53: backups open only with the private key, a changed file is refused, and Firestore's
// own value types survive the round trip.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';
import { GeoPoint, Timestamp } from 'firebase-admin/firestore';
import { MAGIC, decryptBackup, encryptBackup } from './crypt.js';
import { decodeValue, dumpAll, encodeValue, restoreAll } from './dump.js';

const pair = () => crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

test('only the matching private key opens a backup, and a changed file is refused', () => {
  const mine = pair();
  const other = pair();
  const file = encryptBackup('{"path":"users/a","data":{"email":"a@x.bt"}}\n', mine.publicKey);
  assert.equal(file.subarray(0, MAGIC.length).toString(), MAGIC);
  assert.equal(file.includes(Buffer.from('a@x.bt')), false, 'nothing readable in the file');
  assert.equal(decryptBackup(file, mine.privateKey), '{"path":"users/a","data":{"email":"a@x.bt"}}\n');
  assert.throws(() => decryptBackup(file, other.privateKey));
  const changed = Buffer.from(file);
  changed[changed.length - 1] ^= 1;
  assert.throws(() => decryptBackup(changed, mine.privateKey));
  assert.throws(() => decryptBackup(Buffer.from('hello'), mine.privateKey), /Not a Peerlytics backup/);
});

test('the committed public key is a real RSA key of at least 4096 bits', () => {
  const pem = fs.readFileSync(new URL('./backup-public-key.pem', import.meta.url), 'utf8');
  const key = crypto.createPublicKey(pem);
  assert.equal(key.asymmetricKeyType, 'rsa');
  assert.ok(key.asymmetricKeyDetails.modulusLength >= 4096);
  assert.equal(pem.includes('PRIVATE'), false);
});

test('timestamps, places, references and bytes keep their type', () => {
  const db = { doc: (p) => ({ path: p, isRef: true }) };
  const value = { at: new Timestamp(1700000000, 5), where: new GeoPoint(27.47, 89.64), raw: Buffer.from('hi'), list: [new Timestamp(1, 0), 'x'], n: null };
  const back = decodeValue(JSON.parse(JSON.stringify(encodeValue(value))), db);
  assert.ok(back.at.isEqual(value.at));
  assert.ok(back.where.isEqual(value.where));
  assert.equal(back.raw.toString(), 'hi');
  assert.ok(back.list[0].isEqual(new Timestamp(1, 0)));
  assert.equal(back.n, null);
  assert.deepEqual(decodeValue({ $ref: 'groups/g1' }, db), { path: 'groups/g1', isRef: true });
});

// A tiny Firestore and Auth with the calls the dump uses.
function fakeClients(seed, users = []) {
  const store = new Map(Object.entries(seed));
  const childCols = (prefix) => [...new Set([...store.keys()]
    .filter((p) => p.startsWith(prefix) && p.slice(prefix.length).split('/').length >= 2)
    .map((p) => p.slice(prefix.length).split('/')[0]))];
  const colRef = (colPath) => ({
    listDocuments: async () => [...new Set([...store.keys()].filter((p) => p.startsWith(`${colPath}/`))
      .map((p) => p.slice(colPath.length + 1).split('/')[0]))].map((id) => docRef(`${colPath}/${id}`)),
  });
  const docRef = (p) => ({
    path: p,
    get: async () => ({ exists: store.has(p), data: () => store.get(p) }),
    listCollections: async () => childCols(`${p}/`).map((c) => colRef(`${p}/${c}`)),
  });
  const writes = [];
  const db = {
    listCollections: async () => childCols('').map((c) => colRef(c)),
    doc: (p) => ({ path: p }),
    batch: () => ({ set: (ref, data) => writes.push([ref.path, data]), commit: async () => {} }),
  };
  const made = [];
  const claims = [];
  const auth = {
    listUsers: async () => ({ users, pageToken: undefined }),
    getUser: async (uid) => { if (!users.some((u) => u.uid === uid)) throw new Error('none'); },
    createUser: async (u) => made.push(u),
    setCustomUserClaims: async (uid, c) => claims.push([uid, c]),
  };
  return { db, auth, writes, made, claims };
}

test('a dump has every document, subcollections and accounts without passwords, and restores', async () => {
  const c = fakeClients({
    'users/a': { name: 'A', at: new Timestamp(5, 0) },
    'users/a/notifications/n1': { read: false },
    'groups/g1/files/f1': { name: 'Essay' }, // groups/g1 itself does not exist
  }, [{ uid: 'a', email: 'a@x.bt', emailVerified: true, customClaims: { role: 'student' }, passwordHash: 'secret' }]);
  const { text, docs, accounts } = await dumpAll(c);
  assert.deepEqual([docs, accounts], [3, 1]);
  assert.equal(text.includes('secret'), false, 'no password hashes');
  assert.match(text, /groups\/g1\/files\/f1/);

  assert.deepEqual(await restoreAll(c, text), { docs: 3, accounts: 1 });
  assert.equal(c.writes.length, 0, 'a dry run writes nothing');

  const empty = fakeClients({});
  await restoreAll(empty, text, { write: true });
  assert.deepEqual(empty.writes.map(([p]) => p).sort(), ['groups/g1/files/f1', 'users/a', 'users/a/notifications/n1']);
  assert.ok(empty.writes.find(([p]) => p === 'users/a')[1].at.isEqual(new Timestamp(5, 0)));
  assert.deepEqual([empty.made[0].uid, empty.made[0].email], ['a', 'a@x.bt']);
  assert.deepEqual(empty.claims, [['a', { role: 'student' }]]);
});
