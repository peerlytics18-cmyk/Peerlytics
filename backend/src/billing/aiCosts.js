// PEER-74: what the paid AI services cost Peerlytics, and the words a super admin adjusts by hand.
//
//   aiPricing/current   { pangramUsdPer1000Words, openaiInputUsdPer1M, openaiOutputUsdPer1M,
//                         usdToNu, rateOn, monthlyCapUsd, updatedBy, updatedByName, updatedAt }
//   aiSpend/{yyyy-mm}   the month's totals (meter.js) and, for reconciliation, what Pangram and
//                       OpenAI really billed: billed { pangramUsd, openaiUsd, note, by, byName, at }
//   aiUsage/{id}        write-once records; kind 'adjustment' is written here
//
// The prices come from Pangram's and OpenAI's own pages and the rate from the bank, typed in by a
// super admin with the day it is from. Usage records keep the price and rate of their moment, so
// changing them later never changes what was recorded. Every change writes an audit log entry.
import { FieldValue } from 'firebase-admin/firestore';
import { LIMIT_WARNING, monthKey, poolOf } from '../../../src/utils/billing.js';
import { pricingRef, runningSubscription, spendRef } from './meter.js';

export function aiCostMethods({ db, fail, auditRef, auditEntry, now }) {
  const by = (actor) => ({ uid: actor.uid, name: actor.name || actor.email || actor.uid });

  return {
    async saveAiPricing(pricing, actor) {
      const ref = pricingRef(db);
      await db.runTransaction(async (tx) => {
        const before = await tx.get(ref);
        tx.set(ref, { ...pricing, updatedBy: actor.uid, updatedByName: by(actor).name, updatedAt: FieldValue.serverTimestamp() });
        tx.set(
          auditRef(),
          auditEntry(actor, 'AI prices saved', {
            target: `US$1 = Nu. ${pricing.usdToNu} on ${pricing.rateOn}`,
            details: { before: before.exists ? strip(before.data()) : null, after: pricing },
          })
        );
      });
      return { saved: true };
    },

    /** Reconciliation: what Pangram and OpenAI really billed for a month, from their invoices. */
    async setProviderBilled(month, { pangramUsd, openaiUsd, note = '' }, actor) {
      if (month > monthKey(now())) fail(400, 'FUTURE_MONTH');
      const batch = db.batch();
      batch.set(spendRef(db, month), { month, billed: { pangramUsd, openaiUsd, note, by: actor.uid, byName: by(actor).name, at: FieldValue.serverTimestamp() } }, { merge: true });
      batch.set(auditRef(), auditEntry(actor, 'Provider bills recorded', { target: month, details: { month, pangramUsd, openaiUsd, note } }));
      await batch.commit();
      return { month };
    },

    /**
     * Give words back to an institution's pool, or take some away, with a reason: for example a
     * check that billed words but showed nothing. Never below what is used or being checked.
     */
    async adjustWords(subscriptionId, { words, reason }, actor) {
      const at = now();
      const ref = db.collection('subscriptions').doc(subscriptionId);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.get('kind') !== 'semester') fail(404, 'NOT_FOUND');
        const sub = snap.data();
        const pool = poolOf(sub);
        const total = pool.total + words;
        if (total < pool.used + pool.reserved) fail(409, 'BELOW_USED');
        const share = total ? pool.used / total : 1;
        tx.update(ref, {
          wordsTotal: total,
          // A warning sent before comes again if the pool fills up again.
          warned: { near: Boolean(sub.warned?.near) && share >= LIMIT_WARNING, full: Boolean(sub.warned?.full) && pool.used >= total },
        });
        tx.set(db.collection('aiUsage').doc(), {
          kind: 'adjustment',
          at: new Date(at),
          month: monthKey(at),
          collegeId: sub.collegeId,
          subscriptionId,
          words,
          reason,
          by: actor.uid,
          byName: by(actor).name,
        });
        tx.set(
          auditRef(),
          auditEntry(actor, words > 0 ? 'Words given back' : 'Words taken away', {
            target: `${sub.collegeName || sub.collegeId} · ${words > 0 ? '+' : ''}${words.toLocaleString('en-IN')} words`,
            reason,
            collegeId: sub.collegeId,
            details: { subscriptionId, words, before: pool.total, after: total },
          })
        );
        return { wordsTotal: total };
      });
    },

    /**
     * PEER-74: a lecturer's own AI-check words in their institution's running subscription, per
     * module, and how full the institution's pool is. Nothing about other lecturers.
     */
    async lecturerWords({ uid, collegeId }) {
      const sub = await runningSubscription(db, collegeId, now());
      if (!sub) return { subscription: null, words: 0, checks: 0, byCourse: [] };
      const snap = await db.collection('aiUsage').where('lecturerId', '==', uid).where('subscriptionId', '==', sub.id).get();
      const courses = new Map();
      let words = 0;
      let checks = 0;
      for (const d of snap.docs) {
        if (d.get('kind') !== 'check') continue;
        const w = Number(d.get('words')) || 0;
        words += w;
        checks += 1;
        const id = d.get('courseId') || 'none';
        const row = courses.get(id) || { courseId: d.get('courseId') || null, words: 0, checks: 0 };
        courses.set(id, { ...row, words: row.words + w, checks: row.checks + 1 });
      }
      const pool = poolOf(sub);
      return {
        subscription: { startsAt: toMs(sub.startsAt), endsAt: toMs(sub.endsAt), pool: { total: pool.total, used: pool.used, left: pool.left, share: pool.share } },
        words,
        checks,
        byCourse: [...courses.values()].sort((a, b) => b.words - a.words),
      };
    },
  };
}

const toMs = (v) => (typeof v?.toMillis === 'function' ? v.toMillis() : v instanceof Date ? v.getTime() : Number(v) || null);
const strip = (data) => Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'updatedAt'));
