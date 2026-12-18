// PEER-53: a full copy of Firestore (every collection and subcollection) and the sign-in accounts,
// as JSON lines, and the way back. Values Firestore has but JSON hasn't are tagged:
// { $ts: [seconds, nanos] }, { $geo: [lat, lng] }, { $ref: path }, { $bytes: base64 }.
// Accounts keep uid, email, name, verified/disabled and role claims, never password hashes: after
// a restore people set a new password with "Forgot password".
import { DocumentReference, GeoPoint, Timestamp } from 'firebase-admin/firestore';

export function encodeValue(v) {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Timestamp) return { $ts: [v.seconds, v.nanoseconds] };
  if (v instanceof GeoPoint) return { $geo: [v.latitude, v.longitude] };
  if (v instanceof DocumentReference) return { $ref: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { $bytes: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map(encodeValue);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encodeValue(x)]));
}

export function decodeValue(v, db) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => decodeValue(x, db));
  const keys = Object.keys(v);
  if (keys.length === 1) {
    if (keys[0] === '$ts') return new Timestamp(v.$ts[0], v.$ts[1]);
    if (keys[0] === '$geo') return new GeoPoint(v.$geo[0], v.$geo[1]);
    if (keys[0] === '$ref') return db.doc(v.$ref);
    if (keys[0] === '$bytes') return Buffer.from(v.$bytes, 'base64');
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decodeValue(x, db)]));
}

async function* walk(collections) {
  for (const col of collections) {
    // listDocuments also finds "missing" parents that only hold subcollections.
    for (const ref of await col.listDocuments()) {
      const snap = await ref.get();
      if (snap.exists) yield { path: ref.path, data: encodeValue(snap.data()) };
      yield* walk(await ref.listCollections());
    }
  }
}

/** Every document as a line { path, data }, then every account as { account }. */
export async function dumpAll({ db, auth }) {
  const lines = [];
  let docs = 0;
  for await (const d of walk(await db.listCollections())) { lines.push(JSON.stringify(d)); docs += 1; }
  let accounts = 0;
  if (auth) {
    let page;
    do {
      page = await auth.listUsers(1000, page?.pageToken);
      for (const u of page.users) {
        lines.push(JSON.stringify({ account: {
          uid: u.uid, email: u.email ?? null, emailVerified: !!u.emailVerified, displayName: u.displayName ?? null,
          disabled: !!u.disabled, customClaims: u.customClaims ?? null,
        } }));
        accounts += 1;
      }
    } while (page.pageToken);
  }
  return { text: `${lines.join('\n')}\n`, docs, accounts };
}

/**
 * Write a dump back. Without `write`, only counts what it would do. Existing documents are
 * overwritten with the backup's copy; nothing that isn't in the backup is deleted.
 */
export async function restoreAll({ db, auth }, text, { write = false } = {}) {
  let docs = 0;
  let accounts = 0;
  let batch = write ? db.batch() : null;
  let inBatch = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (row.path) {
      docs += 1;
      if (!write) continue;
      batch.set(db.doc(row.path), decodeValue(row.data, db));
      inBatch += 1;
      if (inBatch === 400) { await batch.commit(); batch = db.batch(); inBatch = 0; }
    } else if (row.account) {
      accounts += 1;
      if (!write || !auth) continue;
      const { customClaims, ...a } = row.account;
      try {
        await auth.getUser(a.uid);
      } catch {
        await auth.createUser({ uid: a.uid, email: a.email ?? undefined, emailVerified: a.emailVerified, displayName: a.displayName ?? undefined, disabled: a.disabled });
      }
      if (customClaims) await auth.setCustomUserClaims(a.uid, customClaims);
    }
  }
  if (write && inBatch) await batch.commit();
  return { docs, accounts };
}
