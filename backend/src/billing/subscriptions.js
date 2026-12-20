// PEER-73: plans, an institution's semester subscriptions, their word pools and the invoices that
// pay for them. A super admin does all of it; college admins only read (firestore.rules).
//
//   plans/{id}               { name, pricePerStudent, wordsPerStudent, extraPer1000, semesterStart, semesterEnd, maxStudents, archived }
//   subscriptions/{id}       { kind: 'semester', collegeId, plan: {copy}, seats, startsAt, endsAt,
//                              status: pending | active | expired | suspended | cancelled,
//                              wordsTotal, wordsUsed, wordsReserved, studentsCounted, warned: { near, full } }
//   invoices/{PL-yyyy-nnnn}  { kind: subscription | topup | seats, collegeId, subscriptionId, lines[], totalNu,
//                              words, seats, status: unpaid | paid | void, payment: { amountNu, paidOn, bankRef } }
//   counters/invoices        { [year]: how many invoices were issued that year }
//
// Every bill is an invoice. Recording the bank transfer that pays one is what makes it count: a
// subscription becomes active, a top-up adds words, more seats add seats and their words. Each
// subscription keeps a copy of its plan, so editing or archiving a plan never changes one that
// was sold. Every change writes an audit log entry in the same transaction.
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  DAY_MS,
  LIMIT_WARNING,
  invoiceNumber,
  isoDay,
  overlaps,
  semesterBounds,
  subscriptionQuote,
  toMillis,
  topUpQuote,
} from '../../../src/utils/billing.js';
import { claimJournal, duplicateJournal } from './journals.js';
import { collegeAdminIds } from './collegeAdmins.js';
import { inbox, notice } from '../notifications/notice.js';

const ts = (ms) => Timestamp.fromMillis(ms);
const nu = (n) => `Nu. ${Number(n || 0).toLocaleString('en-IN')}`;
const thousands = (n) => Number(n || 0).toLocaleString('en-IN');

/** What a subscription keeps of its plan. */
export function planCopy(id, plan) {
  return {
    id,
    name: plan.name,
    pricePerStudent: Number(plan.pricePerStudent) || 0,
    wordsPerStudent: Number(plan.wordsPerStudent) || 0,
    extraPer1000: plan.extraPer1000 ?? null,
    maxStudents: plan.maxStudents ?? null,
  };
}

/** The warnings a pool has had, after it grew: a warning comes back once it is below its level again. */
export function warnedAfter(sub, wordsTotal) {
  const share = wordsTotal ? (Number(sub.wordsUsed) || 0) / wordsTotal : 1;
  return { near: Boolean(sub.warned?.near) && share >= LIMIT_WARNING, full: Boolean(sub.warned?.full) && share >= 1 };
}

export function subscriptionMethods({ db, fail, auditRef, auditEntry, now, requireCollege }) {
  const col = (name) => db.collection(name);
  const counter = () => col('counters').doc('invoices');
  const byWho = (actor) => ({ uid: actor.uid, name: actor.name || actor.email || '' });

  async function settings() {
    const snap = await col('paymentSettings').doc('current').get();
    return snap.exists ? snap.data() : {};
  }

  /** Among a transaction's reads: the next invoice number. Returns it with the write that takes it. */
  async function nextInvoice(tx, at) {
    const snap = await tx.get(counter());
    const year = new Date(at).getUTCFullYear();
    const n = ((snap.exists && Number(snap.get(String(year)))) || 0) + 1;
    return { number: invoiceNumber(year, n), take: () => tx.set(counter(), { [String(year)]: n }, { merge: true }) };
  }

  function invoiceDoc({ number, kind, college, sub, lines, words = 0, seats = 0, actor, at, dueDays }) {
    return {
      number,
      kind,
      collegeId: college.id,
      collegeName: college.name,
      subscriptionId: sub.id,
      planId: sub.plan.id || null,
      planName: sub.plan.name,
      period: { startsAt: sub.startsAt, endsAt: sub.endsAt },
      lines,
      totalNu: lines.reduce((sum, l) => sum + l.amountNu, 0),
      words,
      seats,
      status: 'unpaid',
      issuedAt: ts(at),
      dueOn: isoDay(at + (Number(dueDays) >= 0 ? Number(dueDays) : 14) * DAY_MS),
      issuedBy: byWho(actor),
      payment: null,
    };
  }

  async function tellAdmins(tx, collegeId, message, admins) {
    for (const uid of admins) tx.set(inbox(db, uid).doc(), notice({ type: 'payment', message, link: { view: 'admin', screen: 'ca-plan' } }));
  }

  async function subscriptionIn(tx, id) {
    const ref = col('subscriptions').doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('kind') !== 'semester') fail(404, 'NOT_FOUND');
    return { ref, sub: { id: snap.id, ...snap.data() } };
  }

  /** Issue an invoice for a running or suspended subscription (a top-up or more seats). */
  async function issueExtra(subscriptionId, actor, build) {
    const at = now();
    const { dueDays } = await settings();
    return db.runTransaction(async (tx) => {
      const { sub } = await subscriptionIn(tx, subscriptionId);
      if (!['active', 'suspended'].includes(sub.status) || toMillis(sub.endsAt) <= at) fail(409, 'NOT_RUNNING');
      const college = { id: sub.collegeId, name: sub.collegeName };
      const { number, take } = await nextInvoice(tx, at);
      const { kind, lines, words = 0, seats = 0, action, reason } = build(sub);
      take();
      tx.create(col('invoices').doc(number), invoiceDoc({ number, kind, college, sub, lines, words, seats, actor, at, dueDays }));
      tx.set(auditRef(), auditEntry(actor, action, { target: `${college.name} · ${number}`, reason, details: { subscriptionId, invoice: number, words, seats }, collegeId: college.id }));
      return { invoice: number, totalNu: lines.reduce((s, l) => s + l.amountNu, 0) };
    });
  }

  return {
    // ── plans ──────────────────────────────────────────────────────────────────────────────

    async createPlan(plan, actor) {
      const ref = col('plans').doc();
      const batch = db.batch();
      batch.set(ref, { ...plan, archived: false, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      batch.set(auditRef(), auditEntry(actor, 'Plan created', { target: plan.name, details: { planId: ref.id, ...plan } }));
      await batch.commit();
      return { id: ref.id };
    },

    /** Subscriptions keep their copy of the plan, so a change applies to new ones only. */
    async updatePlan(planId, plan, actor) {
      const ref = col('plans').doc(planId);
      const snap = await ref.get();
      if (!snap.exists) fail(404, 'PLAN_NOT_FOUND');
      const batch = db.batch();
      batch.update(ref, { ...plan, updatedAt: FieldValue.serverTimestamp() });
      batch.set(auditRef(), auditEntry(actor, 'Plan edited', { target: plan.name, details: { planId, before: { pricePerStudent: snap.get('pricePerStudent'), wordsPerStudent: snap.get('wordsPerStudent') }, after: plan } }));
      await batch.commit();
      return { id: planId };
    },

    async archivePlan(planId, archived, actor) {
      const ref = col('plans').doc(planId);
      const snap = await ref.get();
      if (!snap.exists) fail(404, 'PLAN_NOT_FOUND');
      const batch = db.batch();
      batch.update(ref, { archived, updatedAt: FieldValue.serverTimestamp() });
      batch.set(auditRef(), auditEntry(actor, archived ? 'Plan archived' : 'Plan restored', { target: snap.get('name'), details: { planId } }));
      await batch.commit();
      return { id: planId, archived };
    },

    /** Only a plan no subscription ever used; archive the others. */
    async deletePlan(planId, actor) {
      const ref = col('plans').doc(planId);
      return db.runTransaction(async (tx) => {
        const [snap, used] = await Promise.all([tx.get(ref), tx.get(col('subscriptions').where('plan.id', '==', planId).limit(1))]);
        if (!snap.exists) fail(404, 'PLAN_NOT_FOUND');
        if (!used.empty) fail(409, 'PLAN_IN_USE');
        tx.delete(ref);
        tx.set(auditRef(), auditEntry(actor, 'Plan deleted', { target: snap.get('name'), details: { planId } }));
        return { id: planId, deleted: true };
      });
    },

    // ── subscriptions ──────────────────────────────────────────────────────────────────────

    /** A pending subscription and its invoice. It becomes active when the invoice is paid. */
    async createSubscription({ collegeId, planId, seats, startOn, endOn, reason = '' }, actor, { renewsFrom = null } = {}) {
      const at = now();
      const [college, { dueDays }] = await Promise.all([requireCollege(collegeId), settings()]);
      const planRef = col('plans').doc(planId);
      return db.runTransaction(async (tx) => {
        const planSnap = await tx.get(planRef);
        if (!planSnap.exists) fail(404, 'PLAN_NOT_FOUND');
        if (planSnap.get('archived')) fail(409, 'PLAN_ARCHIVED');
        const plan = planCopy(planSnap.id, planSnap.data());
        if (plan.maxStudents && seats > plan.maxStudents) fail(409, 'TOO_MANY_SEATS');
        const { startsAt, endsAt } = semesterBounds(startOn, endOn);
        const quote = subscriptionQuote(plan, seats);
        const ref = col('subscriptions').doc();
        const { number, take } = await nextInvoice(tx, at);
        const sub = {
          kind: 'semester',
          collegeId,
          collegeName: college.name,
          plan,
          seats,
          startsAt: ts(startsAt),
          endsAt: ts(endsAt),
          status: 'pending',
          wordsTotal: quote.words,
          wordsUsed: 0,
          wordsReserved: 0,
          studentsCounted: 0,
          warned: { near: false, full: false },
          invoice: number,
          renewsFrom,
          source: 'invoice',
          createdAt: FieldValue.serverTimestamp(),
          createdBy: byWho(actor),
        };
        take();
        tx.create(ref, sub);
        const lines = [{ label: `${plan.name}: ${startOn} to ${endOn}`, qty: seats, unit: 'student', unitNu: plan.pricePerStudent, amountNu: quote.amountNu }];
        tx.create(col('invoices').doc(number), invoiceDoc({ number, kind: 'subscription', college: { id: collegeId, name: college.name }, sub: { ...sub, id: ref.id }, lines, words: quote.words, seats, actor, at, dueDays }));
        tx.set(auditRef(), auditEntry(actor, renewsFrom ? 'Subscription renewed (waiting for payment)' : 'Subscription created (waiting for payment)', {
          target: `${college.name} · ${plan.name} · ${seats} students`,
          reason,
          details: { subscriptionId: ref.id, invoice: number, amountNu: quote.amountNu, words: quote.words, startOn, endOn },
          collegeId,
        }));
        return { id: ref.id, invoice: number, amountNu: quote.amountNu, words: quote.words };
      });
    },

    /** The next semester: the same plan (its current price) and seats unless others are given. */
    async renewSubscription(subscriptionId, { seats, startOn, endOn, reason = '' }, actor) {
      const snap = await col('subscriptions').doc(subscriptionId).get();
      if (!snap.exists || snap.get('kind') !== 'semester') fail(404, 'NOT_FOUND');
      const old = snap.data();
      return this.createSubscription(
        { collegeId: old.collegeId, planId: old.plan.id, seats: seats ?? old.seats, startOn, endOn, reason },
        actor,
        { renewsFrom: subscriptionId }
      );
    },

    async topUp(subscriptionId, { words, pricePer1000, reason = '' }, actor) {
      return issueExtra(subscriptionId, actor, (sub) => {
        const per1000 = pricePer1000 ?? sub.plan.extraPer1000;
        if (per1000 == null) fail(409, 'NO_TOPUP_PRICE');
        const quote = topUpQuote({ extraPer1000: per1000 }, words);
        return {
          kind: 'topup',
          words: quote.words,
          lines: [{ label: 'Extra AI-check words (per 1,000)', qty: quote.words / 1_000, unit: '1,000 words', unitNu: per1000, amountNu: quote.amountNu }],
          action: 'Top-up invoiced',
          reason,
        };
      });
    },

    async addSeats(subscriptionId, { seats, reason = '' }, actor) {
      return issueExtra(subscriptionId, actor, (sub) => {
        if (sub.plan.maxStudents && sub.seats + seats > sub.plan.maxStudents) fail(409, 'TOO_MANY_SEATS');
        const quote = subscriptionQuote(sub.plan, seats);
        return {
          kind: 'seats',
          seats,
          words: quote.words,
          lines: [{ label: `More students for ${sub.plan.name}`, qty: seats, unit: 'student', unitNu: sub.plan.pricePerStudent, amountNu: quote.amountNu }],
          action: 'More seats invoiced',
          reason,
        };
      });
    },

    async suspendSubscription(subscriptionId, reason, actor) {
      return db.runTransaction(async (tx) => {
        const { ref, sub } = await subscriptionIn(tx, subscriptionId);
        if (sub.status !== 'active') fail(409, 'NOT_ACTIVE');
        tx.update(ref, { status: 'suspended', suspendedReason: reason, suspendedAt: FieldValue.serverTimestamp() });
        tx.set(auditRef(), auditEntry(actor, 'Subscription suspended', { target: `${sub.collegeName} · ${sub.plan.name}`, reason, details: { subscriptionId }, collegeId: sub.collegeId }));
        return { status: 'suspended' };
      });
    },

    async resumeSubscription(subscriptionId, reason, actor) {
      return db.runTransaction(async (tx) => {
        const { ref, sub } = await subscriptionIn(tx, subscriptionId);
        if (sub.status !== 'suspended') fail(409, 'NOT_SUSPENDED');
        const others = await tx.get(col('subscriptions').where('collegeId', '==', sub.collegeId));
        if (others.docs.some((d) => d.id !== sub.id && d.get('status') === 'active' && overlaps(d.data(), sub))) fail(409, 'DATES_OVERLAP');
        tx.update(ref, { status: toMillis(sub.endsAt) <= now() ? 'expired' : 'active', suspendedReason: null });
        tx.set(auditRef(), auditEntry(actor, 'Subscription resumed', { target: `${sub.collegeName} · ${sub.plan.name}`, reason, details: { subscriptionId }, collegeId: sub.collegeId }));
        return { status: 'active' };
      });
    },

    /** A pending subscription nobody paid for: it and its unpaid invoices go out of use. */
    async cancelSubscription(subscriptionId, reason, actor) {
      return db.runTransaction(async (tx) => {
        const { ref, sub } = await subscriptionIn(tx, subscriptionId);
        if (sub.status !== 'pending') fail(409, 'NOT_PENDING');
        const unpaid = await tx.get(col('invoices').where('subscriptionId', '==', subscriptionId));
        tx.update(ref, { status: 'cancelled', cancelledReason: reason });
        for (const d of unpaid.docs) if (d.get('status') === 'unpaid') tx.update(d.ref, { status: 'void', voidReason: reason });
        tx.set(auditRef(), auditEntry(actor, 'Subscription cancelled', { target: `${sub.collegeName} · ${sub.plan.name}`, reason, details: { subscriptionId }, collegeId: sub.collegeId }));
        return { status: 'cancelled' };
      });
    },

    // ── invoices ───────────────────────────────────────────────────────────────────────────

    /** Record the bank transfer that pays an invoice, and do what it was for. */
    async payInvoice(number, { amountNu, paidOn, bankRef }, actor) {
      const at = now();
      if (paidOn > isoDay(at)) fail(400, 'DATE_IN_FUTURE');
      const ref = col('invoices').doc(number);
      return db
        .runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) fail(404, 'NOT_FOUND');
          const invoice = snap.data();
          if (invoice.status !== 'unpaid') fail(409, 'ALREADY_REVIEWED');
          if (amountNu !== invoice.totalNu) fail(400, 'AMOUNT_MISMATCH');
          const [takeJournal, { ref: subRef, sub }, others, admins] = await Promise.all([
            claimJournal(tx, db, bankRef, fail),
            subscriptionIn(tx, invoice.subscriptionId),
            tx.get(col('subscriptions').where('collegeId', '==', invoice.collegeId)),
            collegeAdminIds(db, invoice.collegeId, tx),
          ]);
          let change;
          if (invoice.kind === 'subscription') {
            if (sub.status !== 'pending') fail(409, 'NOT_PENDING');
            if (others.docs.some((d) => d.id !== sub.id && d.get('kind') === 'semester' && ['active', 'suspended'].includes(d.get('status')) && overlaps(d.data(), sub))) fail(409, 'DATES_OVERLAP');
            change = { status: toMillis(sub.endsAt) <= at ? 'expired' : 'active', paidAt: FieldValue.serverTimestamp() };
          } else {
            if (!['active', 'suspended'].includes(sub.status)) fail(409, 'NOT_RUNNING');
            const wordsTotal = (Number(sub.wordsTotal) || 0) + (Number(invoice.words) || 0);
            if (invoice.kind === 'seats' && sub.plan.maxStudents && sub.seats + invoice.seats > sub.plan.maxStudents) fail(409, 'TOO_MANY_SEATS');
            change = { wordsTotal, warned: warnedAfter(sub, wordsTotal), ...(invoice.kind === 'seats' ? { seats: FieldValue.increment(invoice.seats) } : {}) };
          }
          takeJournal(number, invoice.collegeId);
          tx.update(subRef, change);
          tx.update(ref, { status: 'paid', paidAt: FieldValue.serverTimestamp(), payment: { amountNu, paidOn, bankRef, recordedBy: byWho(actor) } });
          tx.set(auditRef(), auditEntry(actor, 'Invoice paid', {
            target: `${invoice.collegeName} · ${number}`,
            reason: 'Matched in the bank statement',
            details: { invoice: number, amountNu, bankRef, kind: invoice.kind, words: invoice.words, seats: invoice.seats },
            collegeId: invoice.collegeId,
          }));
          const what = invoice.kind === 'subscription'
            ? `${sub.plan.name} is active from ${isoDay(toMillis(sub.startsAt))} to ${isoDay(toMillis(sub.endsAt) - DAY_MS)}.`
            : invoice.kind === 'topup' ? `${thousands(invoice.words)} words were added.` : `${invoice.seats} more students and ${thousands(invoice.words)} words were added.`;
          await tellAdmins(tx, invoice.collegeId, `Payment of ${nu(amountNu)} for invoice ${number} was received. ${what}`, admins);
          return { status: 'paid', subscription: change.status || sub.status };
        })
        .catch((err) => duplicateJournal(err, fail));
    },

    /** An unpaid invoice that won't be paid. Voiding a subscription's own invoice cancels it. */
    async voidInvoice(number, reason, actor) {
      const ref = col('invoices').doc(number);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) fail(404, 'NOT_FOUND');
        const invoice = snap.data();
        if (invoice.status !== 'unpaid') fail(409, 'ALREADY_REVIEWED');
        const subRef = col('subscriptions').doc(invoice.subscriptionId);
        const sub = invoice.kind === 'subscription' ? await tx.get(subRef) : null;
        tx.update(ref, { status: 'void', voidReason: reason });
        if (sub?.exists && sub.get('status') === 'pending') tx.update(subRef, { status: 'cancelled', cancelledReason: reason });
        tx.set(auditRef(), auditEntry(actor, 'Invoice voided', { target: `${invoice.collegeName} · ${number}`, reason, details: { invoice: number }, collegeId: invoice.collegeId }));
        return { status: 'void' };
      });
    },

    // ── settings ───────────────────────────────────────────────────────────────────────────

    async saveSettings({ reason, ...values }, actor) {
      const ref = col('paymentSettings').doc('current');
      const snap = await ref.get();
      const before = snap.exists ? snap.data() : {};
      const changed = Object.keys(values).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(values[k]));
      const batch = db.batch();
      // merge: PEER-74 keeps its cost settings in the same document.
      batch.set(ref, { ...values, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid, updatedByName: actor.name || actor.email || '' }, { merge: true });
      batch.set(auditRef(), auditEntry(actor, 'Payment settings changed', { target: 'Payment settings', reason, details: { changed } }));
      await batch.commit();
      return { changed };
    },
  };
}
