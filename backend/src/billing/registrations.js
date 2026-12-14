// "Register my institution": someone with a free account asks, a super admin says yes or no.
// Yes makes the institution and turns that person into its admin, who can then buy a plan.
//
//   collegeRequests/{uid}   one per person: the form, status pending | approved | rejected
import { FieldValue } from 'firebase-admin/firestore';
import { applyRole, claimsToRole } from '../auth/roles.js';

/** @param {object} ctx what createBillingStore shares: db, auth, mailer, fail, auditRef, auditEntry, notify, makeCollege */
export function registrationMethods({ db, auth, mailer, fail, auditRef, auditEntry, notify, makeCollege, tellSuperAdmins, superAdminIds }) {
  const requestRef = (uid) => db.collection('collegeRequests').doc(uid);

  /** Read the request for review. Someone who got another role meanwhile keeps that one. */
  async function pending(tx, uid) {
    const snap = await tx.get(requestRef(uid));
    if (!snap.exists) fail(404, 'NOT_FOUND');
    if (snap.get('status') !== 'pending') fail(409, 'ALREADY_REVIEWED');
    return snap.data();
  }

  const reviewed = (actor) => ({ reviewedAt: FieldValue.serverTimestamp(), reviewedBy: actor.uid });

  async function tell(email, subject, text) {
    if (!mailer || !email) return;
    await mailer.send(email, subject, text).catch((err) => console.warn('[billing] registration email failed:', err.message));
  }

  return {
    /** A refused request can be corrected and sent again. */
    async requestCollege(user, form) {
      const admins = await superAdminIds();
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(requestRef(user.uid));
        if (snap.exists && snap.get('status') !== 'rejected') fail(409, 'REQUEST_PENDING');
        tx.set(requestRef(user.uid), {
          ...form,
          uid: user.uid,
          email: user.email || '',
          status: 'pending',
          requestedAt: FieldValue.serverTimestamp(),
        });
        tellSuperAdmins(tx, admins, `asked to register ${form.name}.`, {
          type: 'request', actor: { uid: user.uid, name: user.name || user.email }, screen: 'sa-colleges',
        });
      });
      return { status: 'pending' };
    },

    async approveRequest(uid, actor) {
      const record = await auth.getUser(uid).catch((err) => {
        if (err?.code === 'auth/user-not-found') fail(404, 'USER_NOT_FOUND');
        throw err;
      });
      if (!['student', null].includes(claimsToRole(record.customClaims).role)) fail(409, 'HAS_OTHER_ROLE');
      const collegeRef = db.collection('colleges').doc();
      const request = await db.runTransaction(async (tx) => {
        const r = await pending(tx, uid);
        await makeCollege(tx, collegeRef, { name: r.name, type: r.type, emailDomain: r.emailDomain }, actor, [uid]);
        tx.update(requestRef(uid), { status: 'approved', collegeId: collegeRef.id, ...reviewed(actor) });
        tx.create(auditRef(), auditEntry(actor, 'Registration approved', { target: `${r.email} · ${r.name}`, details: { uid, collegeId: collegeRef.id } }));
        await notify(tx, uid, `approved the registration of ${r.name}. Sign out and in again to open its admin screens.`, {
          type: 'registration', actor, link: { view: 'admin', screen: 'ca-overview' },
        });
        return r;
      });
      // If this fails the institution is there without its admin, and "Appoint admin" finishes it.
      await applyRole({ auth, db, uid, role: 'collegeAdmin', collegeId: collegeRef.id, revoke: true });
      await tell(request.email, `${request.name} is registered on Peerlytics`,
        `Your registration of ${request.name} was approved.\n\nSign in again with this address to choose a plan and invite your lecturers or teachers.`);
      return { status: 'approved', collegeId: collegeRef.id };
    },

    async rejectRequest(uid, reason, actor) {
      const request = await db.runTransaction(async (tx) => {
        const r = await pending(tx, uid);
        tx.update(requestRef(uid), { status: 'rejected', reason, ...reviewed(actor) });
        tx.create(auditRef(), auditEntry(actor, 'Registration rejected', { target: `${r.email} · ${r.name}`, reason, details: { uid } }));
        await notify(tx, uid, `did not approve the registration of ${r.name}: ${reason}`, { type: 'registration', actor });
        return r;
      });
      await tell(request.email, `Your Peerlytics registration of ${request.name}`,
        `Your registration of ${request.name} was not approved: ${reason}\n\nYou can correct it and send it again.`);
      return { status: 'rejected' };
    },
  };
}
