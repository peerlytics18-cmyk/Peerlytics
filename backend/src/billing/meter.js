// PEER-73: what an institution's subscription allows, counted so the limits really stop.
//
//   subscriptions/{id}                       { collegeId, status, startsAt, endsAt, seats, wordsTotal, wordsUsed, wordsReserved, studentsCounted }
//   subscriptions/{id}/students/{uid}        one per student counted against the seats
//   subscriptions/{id}/reservations/{id}     { words, status: reserved | final | released, groupId, expiresAtMs }
//   usage/{collegeId}/months/{yyyy-mm}       { words, checked, unchecked, byLecturer: { uid: words }, byCourse: { id: words } }
//   aiUsage/{id}        PEER-74, write-once: one per analysis that billed something, with the
//                       Pangram words, OpenAI tokens and the cost at the prices and dated rate of
//                       that moment (aiPricing/current); kind 'adjustment' for a super admin's change
//   aiSpend/{yyyy-mm}   PEER-74: the month's totals, compared with the monthly cap before a paid call
//
// When the pool has words for one service but not both, only the writing analysis runs (OpenAI)
// and the AI detector is skipped (PEER-74).
//
// Words are reserved in a transaction before a paid service is called, then finalised with the
// words really sent, or released when nothing answered. A reservation left behind by a crash is
// released by the hourly job. At the limit the work is still handed in, only without the AI
// (submissions/write.js): nothing here ever throws into a submission.
import { FieldValue } from 'firebase-admin/firestore';
import { limitWords } from '../../services/providerSupport.js';
import { maxWords } from '../../services/analysisProviders.js';
import { countWords, isRunning, monthKey, poolOf } from '../../../src/utils/billing.js';
import { capState, costOf, usedAnything } from '../../../src/utils/aiCost.js';
import { getFlag } from '../flags/index.js';

// The text goes to two paid services: the AI detector and the writing analysis.
export const SERVICES_PER_CHECK = 2;
export const RESERVATION_MS = 15 * 60_000;

const subscriptions = (db) => db.collection('subscriptions');
const monthRef = (db, collegeId, now) => db.collection('usage').doc(collegeId).collection('months').doc(monthKey(now));
const withData = (snap) => ({ id: snap.id, ref: snap.ref, ...snap.data() });
export const pricingRef = (db) => db.collection('aiPricing').doc('current');
export const spendRef = (db, month) => db.collection('aiSpend').doc(month);

/** Has this month's spending reached the cap a super admin set? No prices or cap: never. */
export async function capReached(db, now) {
  const [pricing, spend] = await Promise.all([pricingRef(db).get(), spendRef(db, monthKey(now)).get()]);
  if (!pricing.exists) return false;
  return capState(spend.exists ? spend.get('usd') : 0, pricing.get('monthlyCapUsd')).level === 'reached';
}

/** The words of a text that the services are sent: no more than ANALYSIS_MAX_WORDS. */
export function wordsSent(text) {
  return countWords(limitWords(String(text ?? ''), maxWords()).text);
}

/** The most words one hand-in can use: the longest text that is analysed, by every service. */
export const wordsPerSubmission = () => maxWords() * SERVICES_PER_CHECK;

/**
 * The institution's running subscription, or null. `reader` is a transaction or { get: (q) => q.get() }.
 * There is at most one: the server refuses dates that overlap when an invoice is paid.
 */
export async function runningSubscription(db, collegeId, now, reader = { get: (q) => q.get() }) {
  if (!collegeId) return null;
  const snap = await reader.get(subscriptions(db).where('collegeId', '==', collegeId));
  const found = snap.docs.map(withData).find((s) => isRunning(s, now));
  return found || null;
}

/** May this lecturer make assignments and paid workspaces? Their institution's subscription must be running. */
export async function lecturerCovered(db, { role, collegeId }, now = Date.now()) {
  if (role !== 'lecturer' || !collegeId) return false;
  return Boolean(await runningSubscription(db, collegeId, now));
}

/**
 * Student seats. Call it among the reads of a transaction: null when the running subscription has
 * no seat left for the new ones, otherwise a function that writes them down. Without a running
 * subscription nobody is counted and nobody is refused: students can always write and hand in.
 */
export async function takeStudentSeats(tx, db, { collegeId, uids, now }) {
  const sub = await runningSubscription(db, collegeId, now, tx);
  return sub ? seatWriter(tx, sub, uids, now) : () => {};
}

/** Among a transaction's reads: null when `sub` has no seat for the new ones, else their writer. */
async function seatWriter(tx, sub, uids, now) {
  const snaps = await Promise.all(uids.map((uid) => tx.get(sub.ref.collection('students').doc(uid))));
  const fresh = uids.filter((_, i) => !snaps[i].exists);
  if (!fresh.length) return () => {};
  const counted = Number(sub.studentsCounted) || 0;
  if (counted + fresh.length > (Number(sub.seats) || 0)) return null;
  return () => {
    tx.update(sub.ref, { studentsCounted: counted + fresh.length });
    for (const uid of fresh) tx.set(sub.ref.collection('students').doc(uid), { countedAt: new Date(now) });
  };
}

/**
 * Reserve the words of one text, if the subscription allows it.
 * @param {{ db, group: object, groupId?: string, text: string, budget?: number, now: number }} input
 *   budget: how many words this hand-in may still use (the deadline job hands in many files)
 * @returns {Promise<{ words: number, detection?: boolean, reservation?: { subscriptionId, id, collegeId }, reason?: string }>}
 *   words 0: don't call the paid services. detection false: words for the writing analysis only.
 */
export async function reserveWords({ db, group, groupId = null, text, budget = Infinity, now }) {
  const no = (reason) => ({ words: 0, reason });
  if (!(await getFlag('ai_checks_available'))) return no('AI_OFF');
  if (!group?.collegeId) return no('NO_PLAN');
  const words = wordsSent(text) * SERVICES_PER_CHECK;
  if (!words) return no('TOO_SHORT');
  if (words > budget) return no('TOO_LONG');
  try {
    if (await capReached(db, now)) return no('SPEND_CAP');
    return await db.runTransaction(async (tx) => {
      const sub = await runningSubscription(db, group.collegeId, now, tx);
      if (!sub) return no('PLAN_ENDED');
      const left = poolOf(sub).left;
      const oneService = words / SERVICES_PER_CHECK;
      if (left < oneService) return no('POOL_EMPTY');
      const take = left < words ? oneService : words;
      // An assignment's students were counted when they joined. In a workspace a lecturer made and
      // filled by hand, they are counted here.
      const uids = group.assignmentId ? [] : (group.memberIds || []).filter((uid) => !(group.lecturerIds || []).includes(uid));
      const takeSeats = await seatWriter(tx, sub, uids, now);
      if (!takeSeats) return no('STUDENT_LIMIT');
      const ref = sub.ref.collection('reservations').doc();
      takeSeats();
      tx.update(sub.ref, { wordsReserved: FieldValue.increment(take) });
      tx.set(ref, { words: take, status: 'reserved', groupId, at: new Date(now), expiresAtMs: now + RESERVATION_MS });
      return { words: take, detection: take === words, reservation: { subscriptionId: sub.id, id: ref.id, collegeId: group.collegeId } };
    });
  } catch (err) {
    console.warn('[meter] no AI check, the subscription could not be read:', err.message);
    return no('UNKNOWN');
  }
}

/**
 * After the analysis: count the words really sent (at most the reserved ones) and give the rest
 * back. `used` 0 releases the reservation. Never throws: the work is handed in either way.
 * PEER-74: `usage` is what the services billed; when anything was billed or counted, a usage
 * record is written with its cost, and the month's spending goes up.
 * @param {{ db, reservation, used: number, group?: object, now: number, usage?: object,
 *           fileId?: string, groupId?: string, detection?: boolean }} input
 */
export async function settleWords({ db, reservation, used, group = {}, now, usage = {}, fileId = null, groupId = null, detection = true }) {
  if (!reservation) return;
  const subRef = db.collection('subscriptions').doc(reservation.subscriptionId);
  const ref = subRef.collection('reservations').doc(reservation.id);
  try {
    const counted = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('status') !== 'reserved') return 0; // the job released it meanwhile
      const words = Number(snap.get('words')) || 0;
      const take = Math.max(0, Math.min(words, Math.round(used) || 0));
      tx.update(subRef, { wordsReserved: FieldValue.increment(-words), ...(take ? { wordsUsed: FieldValue.increment(take) } : {}) });
      tx.update(ref, { status: take ? 'final' : 'released', used: take, settledAtMs: now });
      return take;
    });
    const [lecturerId] = group.lecturerIds || [];
    await monthRef(db, reservation.collegeId, now).set(
      {
        [counted ? 'checked' : 'unchecked']: FieldValue.increment(1),
        ...(counted
          ? {
              words: FieldValue.increment(counted),
              ...(lecturerId ? { byLecturer: { [lecturerId]: FieldValue.increment(counted) } } : {}),
              ...(group.courseId ? { byCourse: { [group.courseId]: FieldValue.increment(counted) } } : {}),
            }
          : {}),
      },
      { merge: true }
    );
    if (counted || usedAnything(usage)) {
      await recordUsage(db, { reservation, counted, usage, group, now, fileId, groupId, detection, lecturerId });
    }
  } catch (err) {
    console.warn('[meter] could not settle a reservation:', err.message);
  }
}

/** One write-once usage record and the month's spending, in one batch. */
async function recordUsage(db, { reservation, counted, usage, group, now, fileId, groupId, detection, lecturerId }) {
  const pricing = await pricingRef(db).get();
  const cost = costOf(usage, pricing.exists ? pricing.data() : null);
  const month = monthKey(now);
  const n = (v) => Math.max(0, Math.round(Number(v) || 0));
  const inc = (v) => FieldValue.increment(v);
  const [pangramWords, openaiInputTokens, openaiOutputTokens] = [n(usage.pangramWords), n(usage.openaiInputTokens), n(usage.openaiOutputTokens)];
  const batch = db.batch();
  batch.set(db.collection('aiUsage').doc(), {
    kind: 'check',
    at: new Date(now),
    month,
    collegeId: reservation.collegeId,
    subscriptionId: reservation.subscriptionId,
    reservationId: reservation.id,
    groupId: groupId ?? null,
    fileId: fileId ?? null,
    courseId: group.courseId ?? null,
    assignmentId: group.assignmentId ?? null,
    lecturerId: lecturerId ?? null,
    words: counted,
    detection,
    pangramWords,
    openaiInputTokens,
    openaiOutputTokens,
    ...cost,
  });
  const usd = cost.usd ?? 0;
  batch.set(
    spendRef(db, month),
    {
      month,
      usd: inc(usd),
      pangramUsd: inc(cost.pangramUsd ?? 0),
      openaiUsd: inc(cost.openaiUsd ?? 0),
      checks: inc(1),
      words: inc(counted),
      pangramWords: inc(pangramWords),
      openaiInputTokens: inc(openaiInputTokens),
      openaiOutputTokens: inc(openaiOutputTokens),
      ...(cost.usd == null ? { unpriced: inc(1) } : {}),
      byCollege: { [reservation.collegeId]: { usd: inc(usd), words: inc(counted), checks: inc(1) } },
    },
    { merge: true }
  );
  await batch.commit();
}

/** The hourly job: give back the words of reservations that a crash left behind. Returns how many. */
export async function releaseStale({ db, now }) {
  let released = 0;
  const running = await subscriptions(db).where('status', '==', 'active').get();
  for (const sub of running.docs) {
    if (!(Number(sub.get('wordsReserved')) > 0)) continue;
    const stale = await sub.ref.collection('reservations').where('status', '==', 'reserved').get();
    for (const r of stale.docs) {
      if ((Number(r.get('expiresAtMs')) || 0) > now) continue;
      const done = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(r.ref);
        if (fresh.get('status') !== 'reserved') return false;
        tx.update(sub.ref, { wordsReserved: FieldValue.increment(-(Number(fresh.get('words')) || 0)) });
        tx.update(r.ref, { status: 'released', settledAtMs: now, stale: true });
        return true;
      });
      if (done) released += 1;
    }
  }
  return released;
}

