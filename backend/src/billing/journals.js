// PEER-72: one payment per bank journal number, even when two are sent at the same moment.
// PEER-73: the bank reference that pays an invoice takes the same key.
//
//   paymentJournals/{JOURNAL}   { paymentId, collegeId, at }
//
// The key is created in the same transaction as the payment, so a second payment with the same
// number fails there instead of slipping past a query made before either was written. Payments
// sent before PEER-72 have no key, so the query by journal number still runs too. Clients can't
// read or write the keys (firestore.rules has no match for them, so it denies).
import { FieldValue } from 'firebase-admin/firestore';

const COLLECTION = 'paymentJournals';
const ALREADY_EXISTS = 6;

/** The key document of a journal number. paymentBody already trims and upper-cases it. */
export const journalRef = (db, journalNo) => db.collection(COLLECTION).doc(String(journalNo).trim().toUpperCase());

/**
 * Among a transaction's reads: fail with DUPLICATE_JOURNAL when the number was used before.
 * Returns a function that writes the key; call it with the new payment's id.
 */
export async function claimJournal(tx, db, journalNo, fail) {
  const key = journalRef(db, journalNo);
  const [held, earlier] = await Promise.all([
    tx.get(key),
    tx.get(db.collection('payments').where('journalNo', '==', journalNo).limit(1)),
  ]);
  if (held.exists || !earlier.empty) fail(409, 'DUPLICATE_JOURNAL');
  return (paymentId, collegeId = '') => tx.create(key, { paymentId, collegeId, at: FieldValue.serverTimestamp() });
}

/** A transaction that lost the race to create the key: the number was used. */
export function duplicateJournal(err, fail) {
  // The payment itself has a fresh id, so the key is the only document these transactions create
  // that can already exist.
  if (err?.code === ALREADY_EXISTS) fail(409, 'DUPLICATE_JOURNAL');
  throw err;
}

/** Batch writers that delete the keys of these payment or paid-invoice snapshots, when they go. */
const keyOf = (d) => d.get('payment')?.bankRef || d.get('journalNo') || null;
export const journalDeletes = (db, docs) => docs.filter(keyOf).map((d) => (b) => b.delete(journalRef(db, keyOf(d))));
