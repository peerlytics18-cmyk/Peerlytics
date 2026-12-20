// One AI check of one document, paid for by a student when no plan covers it. It only checks the
// writing and the AI likelihood of that document: it never hands work in, and handing in never
// uses it. The payment is checked by hand like a college's:
//
//   groups/{id}.paidChecks.{fileId}   { status: pending | ready | running | used | rejected, paymentId, ... }
//   groups/{id}.openChecks            how many are pending, ready or running (the workspace can't be deleted then)
//   payments/{id}                     { kind: 'check', groupId, fileId, ... }
//   groups/{id}/aiChecks/{paymentId}  the report
//
// A document gets one, so the AI score can't be bought again and again until the text passes. It
// is only used up when both the AI detection and the writing analysis answered. Clients can't
// write any of this (firestore.rules).
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { APPROVAL_TIME, CHECK_MAX_WORDS, CHECK_PRICE, paymentAppsOf } from '../../../src/utils/billing.js';
import { getFlag } from '../flags/index.js';
import { planHasChecks } from './usage.js';
import { claimJournal, duplicateJournal } from './journals.js';

const LEASE_MS = 5 * 60_000; // a run older than this crashed, and the check can be used again
const OPEN = ['pending', 'ready', 'running'];
const usable = (check, now) =>
  check?.status === 'ready' || (check?.status === 'running' && now - check.startedAtMs >= LEASE_MS);
const checkPath = (fileId) => new FieldPath('paidChecks', fileId);

export const paidCheckOf = (group, fileId) => group?.paidChecks?.[fileId] || null;
export const isOpenCheck = (check) => OPEN.includes(check?.status);

/** Take the document's paid check for one run. False when there is none to use. */
export async function claimPaidCheck({ db, groupId, fileId, now }) {
  const ref = db.collection('groups').doc(groupId);
  return db.runTransaction(async (tx) => {
    const check = paidCheckOf((await tx.get(ref)).data(), fileId);
    if (!usable(check, now)) return false;
    tx.update(ref, checkPath(fileId), { ...check, status: 'running', startedAtMs: now });
    return true;
  });
}

/** After the run: used up, or ready again when the services did not both answer. */
export async function settlePaidCheck({ db, groupId, fileId, used, now }) {
  const ref = db.collection('groups').doc(groupId);
  await db
    .runTransaction(async (tx) => {
      const check = paidCheckOf((await tx.get(ref)).data(), fileId);
      if (check?.status !== 'running') return;
      if (!used) return tx.update(ref, checkPath(fileId), { ...check, status: 'ready', startedAtMs: null });
      tx.update(ref, checkPath(fileId), { ...check, status: 'used', usedAt: new Date(now).toISOString() }, 'openChecks', FieldValue.increment(-1));
    })
    .catch((err) => console.warn('[checks] could not settle a paid check:', err.message)); // the lease frees it
}

export function singleCheckMethods({ db, fail, auditRef, auditEntry, now, tellSuperAdmins = () => {}, superAdminIds = async () => [] }) {
  const groupOf = (id) => db.collection('groups').doc(id);
  const settingsRef = db.collection('paymentSettings').doc('current');
  const priceOf = (snap) => (snap.exists && Number(snap.get('checkPrice'))) || CHECK_PRICE;
  const memberGroup = (snap, uid) => {
    if (!snap.exists || !(snap.get('memberIds') || []).includes(uid)) fail(404, 'GROUP_NOT_FOUND');
    return snap.data();
  };
  const fileOf = async (groupId, fileId, read = (ref) => ref.get()) => {
    const snap = await read(groupOf(groupId).collection('files').doc(fileId));
    if (!snap.exists) fail(404, 'ITEM_NOT_FOUND');
    return snap;
  };

  return {
    /** What a student sees for one document: is it on sale, where to pay, how far it is, and the report. */
    async checkInfo(user, groupId, fileId) {
      const [snap, settings, available] = await Promise.all([groupOf(groupId).get(), settingsRef.get(), getFlag('ai_checks_available')]);
      const group = memberGroup(snap, user.uid);
      const file = await fileOf(groupId, fileId);
      const check = paidCheckOf(group, fileId);
      const [covered, report] = await Promise.all([
        planHasChecks(db, group, now()),
        check?.status === 'used' ? groupOf(groupId).collection('aiChecks').doc(check.paymentId).get() : null,
      ]);
      return {
        available,
        covered,
        fileId,
        fileName: file.get('name') || 'Document',
        price: priceOf(settings),
        maxWords: CHECK_MAX_WORDS,
        approvalTime: APPROVAL_TIME,
        status: check?.status || 'none',
        reason: check?.reason || '',
        paymentApps: paymentAppsOf(settings.exists ? settings.data() : null), // PEER-36
        account: settings.exists
          ? { bank: settings.get('bank'), name: settings.get('accountName'), number: settings.get('accountNumber'), refundPolicy: settings.get('refundPolicy') || '' }
          : null,
        report: report?.exists ? report.data() : null,
      };
    },

    /** Send the journal number of a payment. One waiting or approved payment per document. */
    async buyCheck(user, groupId, { fileId, ...body }) {
      if (!(await getFlag('ai_checks_available'))) fail(503, 'AI_OFF');
      const at = now();
      if (body.paidOn > new Date(at).toISOString().slice(0, 10)) fail(400, 'DATE_IN_FUTURE');
      if (await planHasChecks(db, memberGroup(await groupOf(groupId).get(), user.uid), at)) fail(409, 'PLAN_COVERS');

      const ref = db.collection('payments').doc();
      const admins = await superAdminIds();
      await db.runTransaction(async (tx) => {
        const [snap, file, settings, takeJournal] = await Promise.all([
          tx.get(groupOf(groupId)),
          tx.get(groupOf(groupId).collection('files').doc(fileId)),
          tx.get(settingsRef),
          claimJournal(tx, db, body.journalNo, fail), // PEER-72
        ]);
        const group = memberGroup(snap, user.uid);
        if (!file.exists) fail(404, 'ITEM_NOT_FOUND');
        const status = paidCheckOf(group, fileId)?.status;
        if (status === 'pending') fail(409, 'PAYMENT_PENDING');
        if (status && status !== 'rejected') fail(409, 'CHECK_EXISTS');
        if (!settings.exists) fail(409, 'PAYMENTS_OFF');
        if (!paymentAppsOf(settings.data()).includes(body.method)) fail(400, 'METHOD_NOT_ACCEPTED');
        const price = priceOf(settings);
        if (body.amount !== price) fail(400, 'AMOUNT_MISMATCH');

        const groupName = group.name || 'Workspace';
        const fileName = file.get('name') || 'Document';
        takeJournal(ref.id);
        tx.create(ref, {
          kind: 'check',
          groupId,
          groupName,
          fileId,
          fileName,
          collegeId: '', // not a college's payment, so no college admin can read it
          collegeName: `Document: ${fileName} (${groupName})`,
          payerUid: user.uid,
          payerName: user.name || '',
          payerEmail: user.email || '',
          plan: { id: 'single-check', name: 'One AI check', price },
          ...body,
          status: 'pending',
          submittedAt: FieldValue.serverTimestamp(),
        });
        tx.update(groupOf(groupId), checkPath(fileId), { status: 'pending', paymentId: ref.id, by: user.uid, sentAtMs: at }, 'openChecks', FieldValue.increment(1));
        tx.set(auditRef(), auditEntry(user, 'Payment sent for checking', { target: `${fileName} · ${body.journalNo}`, details: { paymentId: ref.id, amount: body.amount, groupId, fileId } }));
        tellSuperAdmins(tx, admins, `sent payment ${body.journalNo} for one AI check of "${fileName}".`, {
          type: 'request', actor: { uid: user.uid, name: user.name || user.email }, screen: 'sa-queue',
        });
      }).catch((err) => duplicateJournal(err, fail));
      return { id: ref.id, status: 'pending' };
    },

    /** Called by approvePayment and rejectPayment inside their transaction, after its reads. */
    async reviewCheck(tx, payment, paymentId, { approved, reason }) {
      const groupRef = groupOf(payment.groupId);
      const [group, file] = await Promise.all([
        tx.get(groupRef),
        payment.fileId ? tx.get(groupRef.collection('files').doc(payment.fileId)) : null,
      ]);
      if (approved && (!group.exists || !file?.exists)) fail(409, 'WORKSPACE_GONE');
      if (!group.exists || !payment.fileId) return () => {};
      return () =>
        tx.update(
          groupRef,
          checkPath(payment.fileId),
          approved ? { status: 'ready', paymentId, by: payment.payerUid } : { status: 'rejected', paymentId, reason },
          // Rejected, not removed, so the student sees why and can send another payment.
          ...(approved ? [] : ['openChecks', FieldValue.increment(-1)])
        );
    },
  };
}
