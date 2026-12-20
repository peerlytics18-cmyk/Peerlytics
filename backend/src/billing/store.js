// Billing, colleges and college-admin data in Firestore, written with the Admin SDK only
// (firestore.rules lets clients read these collections but never write them). Every change a
// super admin or college admin makes writes an auditLog entry in the same batch or transaction.
//
//   colleges/{collegeId}                 { name, emailDomain, adminUids[] }
//   collegeRequests/{uid}                a person asking to register their institution (registrations.js)
//   lecturerInvites/{email}              an open lecturer invitation (auth/accountSetup.js)
//   plans, subscriptions, invoices       semester subscriptions and their word pools (subscriptions.js, PEER-73)
//   paymentSettings/current              the bank account printed on invoices
//   usage/{collegeId}/months/{yyyy-mm}   AI-check words and hand-ins (meter.js)
//   auditLog/{entryId}                   write-once: who, when, what and why
import { FieldValue } from 'firebase-admin/firestore';
import { DAY_MS, emailMatchesDomain, isRunning, monthKey, monthsBetween, poolOf, subscriptionState, toMillis } from '../../../src/utils/billing.js';
import { applyRole, claimsToRole } from '../auth/roles.js';
import { resetTwoStep } from '../auth/two-step.js';
import { aiCostMethods } from './aiCosts.js';
import { subscriptionMethods } from './subscriptions.js';
import { inbox, notice, superAdminIds } from '../notifications/notice.js';
import { collegeIdsOf } from './auditColleges.js';
import { registrationMethods } from './registrations.js';
import { invitation } from '../email/templates.js';
import { siteOf } from '../email/layout.js';
import { pilotMethods } from './pilots.js';
import { deleteFeedback } from '../feedback/routes.js';
import { findSuccessor, handOverWrites, needsSuccessor, teachingCounts, teachingOf } from './handOver.js';

export class StoreError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const fail = (status, code) => {
  throw new StoreError(status, code);
};
const IN_CHUNK = 30; // Firestore's limit for 'in' and 'array-contains-any'

function chunks(list, size = IN_CHUNK) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * What a college admin sees of a subscription: its state, seats and words, and how many words it
 * will have used by its end at the pace so far (PEER-73).
 */
export function subscriptionSummary(sub, at) {
  const pool = poolOf(sub);
  const state = subscriptionState(sub, at);
  const start = sub.startsAt;
  const end = sub.endsAt;
  const days = Math.max(1, (Math.min(at, end) - start) / DAY_MS);
  const perDay = at > start ? pool.used / days : 0;
  const projected = at < end ? Math.round(pool.used + perDay * Math.max(0, (end - at) / DAY_MS)) : pool.used;
  return {
    id: sub.id,
    status: state.status,
    daysLeft: state.daysLeft,
    planName: sub.plan?.name || '',
    seats: sub.seats,
    studentsCounted: Number(sub.studentsCounted) || 0,
    startsAt: start,
    endsAt: end,
    pool,
    projected,
    runsOut: pool.total > 0 && projected > pool.total,
  };
}

/**
 * @param {{ db: FirebaseFirestore.Firestore, auth: import('firebase-admin/auth').Auth,
 *           mailer?: { send(to: string, subject: string, text: string): Promise<void> } | null,
 *           now?: () => number }} deps
 */
export function createBillingStore({ db, auth, mailer = null, now = Date.now }) {
  const col = (name) => db.collection(name);
  const auditRef = () => col('auditLog').doc();

  /** One auditLog entry. `actor` is req.user plus a display name. */
  function auditEntry(actor, action, { target = '', reason = '', details = {}, collegeId = null } = {}) {
    return {
      // PEER-36: the institutions an entry is about, so a college admin can read their own.
      collegeIds: collegeIdsOf(collegeId, details.collegeId, details.fromCollegeId),
      at: FieldValue.serverTimestamp(),
      actorUid: actor.uid,
      actorName: actor.name || actor.email || actor.uid,
      action,
      target,
      reason: reason || '',
      details,
    };
  }

  async function profile(uid) {
    const snap = await col('users').doc(uid).get();
    return snap.exists ? { uid, ...snap.data() } : null;
  }

  /** One notification (PEER-38: with its kind, who did it and where it leads). */
  async function notify(tx, uid, message, { type = 'payment', actor = null, link = null } = {}) {
    tx.set(inbox(db, uid).doc(), notice({ type, message, actor, link }));
  }

  /** Tell every super admin about something waiting for them. Their ids are read before the writes. */
  const tellSuperAdmins = (writer, ids, message, { type, actor, screen }) =>
    ids.forEach((uid) => writer.set(inbox(db, uid).doc(), notice({ type, message, actor, link: { view: 'admin', screen } })));

  /** The account behind uid, if this actor may edit or delete it (PEER-35). */
  async function manageable(uid, actor) {
    if (uid === actor.uid) fail(403, 'CANNOT_CHANGE_SELF');
    let record;
    try {
      record = await auth.getUser(uid);
    } catch (err) {
      if (err?.code === 'auth/user-not-found') fail(404, 'USER_NOT_FOUND');
      throw err;
    }
    const claims = claimsToRole(record.customClaims);
    const stored = await profile(uid);
    const role = claims.role ?? stored?.role ?? null;
    const collegeId = claims.collegeId ?? stored?.collegeId ?? null;
    if (role === 'superAdmin') fail(403, 'SUPERADMIN_LOCKED');
    // A college admin reaches only their own college's lecturers; anyone else looks absent.
    if (actor.role !== 'superAdmin' && (role !== 'lecturer' || !actor.collegeId || collegeId !== actor.collegeId)) fail(404, 'LECTURER_NOT_FOUND');
    return { uid, role, collegeId, email: record.email || stored?.email || null, name: stored?.name || record.displayName || null };
  }

  /** PEER-41: the lecturer at this college who takes over someone's classes and modules. */
  async function successorFor(uid, successorId, collegeId) {
    const successor = await findSuccessor(db, uid, successorId, collegeId);
    if (successor === false) fail(400, 'SUCCESSOR_INVALID');
    return successor;
  }

  /** Commit batch writes in pieces under Firestore's 500 per batch. */
  async function commitAll(writes) {
    for (const part of chunks(writes, 450)) {
      const batch = db.batch();
      for (const write of part) write(batch);
      await batch.commit();
    }
  }

  /** A college's classes and their modules, as snapshots (PEER-36, PEER-41). */
  async function collegeTeachingDocs(collegeId) {
    const classDocs = (await col('classes').where('collegeId', '==', collegeId).get()).docs;
    const courseDocs = [];
    for (const ids of chunks(classDocs.map((d) => d.id))) {
      courseDocs.push(...(await col('courses').where('classId', 'in', ids).get()).docs);
    }
    return { classDocs, courseDocs };
  }

  /**
   * Delete an account for good (PEER-35; PEER-41 hand-over; PEER-42 also by its owner): the person
   * leaves every workspace's member and lecturer lists and their class, gives back their seat and
   * any open invitation, and their profile, inbox and sign-in go. Handed-in work, reports and
   * grades stay: they belong to the group and the lecturer. Groups made for an assignment keep
   * their students, so the course's places stay right.
   */
  async function removeAccount(who, { reason, successorId }, actor) {
    const { uid } = who;
    // PEER-41: a lecturer's classes and modules go to the lecturer the admin picked.
    const [teaching, asMember, successor, place] = await Promise.all([
      teachingOf(db, uid),
      col('groups').where('memberIds', 'array-contains', uid).get(),
      successorFor(uid, successorId, who.collegeId),
      col('studentClasses').doc(uid).get(),
    ]);
    if (!successor && needsSuccessor(uid, teaching)) fail(409, 'HAND_OVER_REQUIRED');
    const writes = handOverWrites(uid, successor, teaching);
    for (const g of asMember.docs) {
      if (g.get('assignmentId')) continue;
      writes.push((b) => b.update(g.ref, { memberIds: FieldValue.arrayRemove(uid) }));
    }
    // PEER-42: a student also leaves their class, so its student count stays right.
    if (place.exists && place.get('classId')) {
      const klass = col('classes').doc(place.get('classId'));
      writes.push((b) => b.delete(klass.collection('members').doc(uid)));
      writes.push((b) => b.update(klass, { studentCount: FieldValue.increment(-1) }));
      writes.push((b) => b.delete(place.ref));
    }
    if (who.email) writes.push((b) => b.delete(col('lecturerInvites').doc(who.email.toLowerCase())));
    writes.push((b) => b.delete(col('users').doc(uid)));
    writes.push((b) =>
      b.set(auditRef(), auditEntry(actor, 'Account deleted', {
        target: `${who.name || who.email || uid}${who.role ? ` · ${who.role}` : ''}`,
        reason,
        details: { uid, role: who.role, collegeId: who.collegeId, workspaces: teaching.groups.length + asMember.size, ...(successor ? { handedTo: successor.uid, handedToName: successor.name, ...teachingCounts(teaching) } : {}) },
      }))
    );
    await commitAll(writes);
    // Their own inbox; deleting the profile leaves its subcollections behind.
    await db.recursiveDelete(inbox(db, uid));
    // PEER-43: and the devices they turned push on for.
    await db.recursiveDelete(db.collection('users').doc(uid).collection('fcmTokens'));
    await deleteFeedback(db, 'uid', uid); // PEER-54
    // Last: if anything above failed, the account is still there and the delete can be tried again.
    await auth.deleteUser(uid);
    return { uid, deleted: true };
  }

  async function requireCollege(collegeId) {
    const snap = await col('colleges').doc(collegeId).get();
    if (!snap.exists) fail(404, 'COLLEGE_NOT_FOUND');
    return { id: snap.id, ...snap.data() };
  }

  /** Lecturers who joined this college by invitation (or were set by a super admin). */
  async function collegeLecturerProfiles(college) {
    const snap = await col('users').where('collegeId', '==', college.id).get();
    return snap.docs.filter((d) => d.get('role') === 'lecturer').map((d) => ({ uid: d.id, ...d.data() }));
  }

  /** The invitation email; true when it was sent. Failures are logged, not thrown. */
  async function sendInviteEmail(email, college, actor, role = 'lecturer') {
    if (!mailer) return false;
    try {
      // PEER-66: the branded invitation, with a button to sign up.
      const mail = invitation({ email, collegeName: college.name, inviterName: actor.name, role, site: siteOf() });
      await mailer.send(email, mail.subject, mail.text, mail.html);
      return true;
    } catch (err) {
      console.warn('[billing] invite email failed:', err.message);
      return false;
    }
  }

  async function accountByEmail(email) {
    try {
      return await auth.getUserByEmail(email);
    } catch (err) {
      if (err?.code === 'auth/user-not-found') return null;
      throw err;
    }
  }

  async function groupsOfLecturers(uids) {
    const groups = new Map();
    for (const part of chunks(uids)) {
      if (!part.length) continue;
      const snap = await col('groups').where('lecturerIds', 'array-contains-any', part).get();
      for (const d of snap.docs) groups.set(d.id, { id: d.id, ...d.data() });
    }
    return [...groups.values()];
  }

  /** An institution's semester subscriptions, newest first. */
  async function subscriptionsOf(collegeId) {
    const snap = await col('subscriptions').where('collegeId', '==', collegeId).get();
    return snap.docs
      .filter((d) => d.get('kind') === 'semester')
      .map((d) => ({ id: d.id, ...d.data(), startsAt: toMillis(d.get('startsAt')), endsAt: toMillis(d.get('endsAt')) }))
      .sort((a, b) => b.startsAt - a.startsAt);
  }

  /** Writes one institution inside a transaction that has only read so far. Its domain must be free. */
  async function makeCollege(tx, ref, { name, type = 'college', emailDomain = '' }, actor, adminUids = []) {
    const domainRef = emailDomain ? col('collegeDomains').doc(emailDomain) : null;
    if (domainRef) {
      const [domain, taken] = await Promise.all([
        tx.get(domainRef),
        tx.get(col('colleges').where('emailDomain', '==', emailDomain).limit(1)),
      ]);
      if (domain.exists || !taken.empty) fail(409, 'DOMAIN_TAKEN');
      tx.create(domainRef, { collegeId: ref.id, name }); // holds the domain for this college
    }
    tx.create(ref, { name, type, emailDomain, adminUids, createdAt: FieldValue.serverTimestamp(), createdBy: actor.uid });
    tx.create(auditRef(), auditEntry(actor, 'College added', { target: emailDomain ? `${name} · @${emailDomain}` : name, details: { collegeId: ref.id, type } }));
  }


  return {
    auditEntry,
    ...registrationMethods({ db, auth, mailer, fail, auditRef, auditEntry, notify, makeCollege, tellSuperAdmins, superAdminIds: () => superAdminIds(db) }),
    ...subscriptionMethods({ db, fail, auditRef, auditEntry, now, requireCollege }),
    ...aiCostMethods({ db, fail, auditRef, auditEntry, now }),
    ...pilotMethods({ db, auth, fail, auditRef, auditEntry, now, makeCollege, requireCollege, accountByEmail, sendInviteEmail, commitAll, removeAccount }),

    /** Write one auditLog entry on its own (role changes in auth/routes.js). */
    async audit(actor, action, opts) {
      await auditRef().set(auditEntry(actor, action, opts));
    },

    // ── super admin: colleges and users ────────────────────────────────────────────────────

    async createCollege(college, actor) {
      const ref = col('colleges').doc();
      await db.runTransaction((tx) => makeCollege(tx, ref, college, actor));
      return { id: ref.id };
    },

    /**
     * Change an institution's name, type or email domain (PEER-36). A new domain is claimed in the
     * same transaction (collegeDomains/{domain}) and the old one is let go. The name is also
     * changed on its subscriptions and open invitations; invoices keep the name they were issued to.
     */
    async updateCollege(collegeId, { name, type, emailDomain, reason = '' }, actor) {
      const ref = col('colleges').doc(collegeId);
      const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) fail(404, 'COLLEGE_NOT_FOUND');
        const before = snap.data();
        const oldDomain = before.emailDomain || '';
        const domainChanged = emailDomain !== oldDomain;
        const newDomainRef = domainChanged && emailDomain ? col('collegeDomains').doc(emailDomain) : null;
        const oldDomainRef = domainChanged && oldDomain ? col('collegeDomains').doc(oldDomain) : null;
        const [held, taken, oldHeld, subs, invites] = await Promise.all([
          newDomainRef ? tx.get(newDomainRef) : null,
          newDomainRef ? tx.get(col('colleges').where('emailDomain', '==', emailDomain).limit(1)) : null,
          oldDomainRef ? tx.get(oldDomainRef) : null,
          before.name !== name ? tx.get(col('subscriptions').where('collegeId', '==', collegeId)) : null,
          before.name !== name ? tx.get(col('lecturerInvites').where('collegeId', '==', collegeId)) : null,
        ]);
        if (held?.exists || (taken && !taken.empty)) fail(409, 'DOMAIN_TAKEN');
        // Institutions made before types existed are colleges.
        const was = { name: before.name, type: before.type || 'college', emailDomain: oldDomain };
        const changed = ['name', 'type', 'emailDomain'].filter((k) => was[k] !== { name, type, emailDomain }[k]);
        if (changed.length === 0) return { changed };
        if (newDomainRef) tx.create(newDomainRef, { collegeId, name });
        if (oldHeld?.exists && oldHeld.get('collegeId') === collegeId) tx.delete(oldDomainRef);
        tx.update(ref, { name, type, emailDomain, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
        if (before.name !== name) {
          for (const d of subs.docs) tx.update(d.ref, { collegeName: name });
          for (const d of invites.docs) tx.update(d.ref, { collegeName: name });
        }
        tx.set(auditRef(), auditEntry(actor, 'Institution edited', {
          target: before.name === name ? name : `${before.name} → ${name}`,
          reason,
          details: { collegeId, changed, from: { name: before.name, type: before.type || 'college', emailDomain: oldDomain }, to: { name, type, emailDomain } },
        }));
        return { changed };
      });
      return { id: collegeId, ...result };
    },

    /**
     * Remove an institution for good (PEER-36). Refused while it has a running plan, a payment
     * waiting, lecturers, classes or workspaces, so nothing anyone made is lost: move or remove
     * those first. Its admins become free (student) accounts and are signed out; its open invitations
     * and domain go. Its subscriptions, invoices and the audit log are kept as records (PEER-73).
     */
    async removeCollege(collegeId, { reason }, actor) {
      const college = await requireCollege(collegeId);
      const [subs, unpaid, people, classes, groups, invites] = await Promise.all([
        subscriptionsOf(collegeId),
        col('invoices').where('collegeId', '==', collegeId).where('status', '==', 'unpaid').limit(1).get(),
        col('users').where('collegeId', '==', collegeId).get(),
        col('classes').where('collegeId', '==', collegeId).limit(1).get(),
        col('groups').where('collegeId', '==', collegeId).limit(1).get(),
        col('lecturerInvites').where('collegeId', '==', collegeId).get(),
      ]);
      // A subscription that is running, paid for later or suspended still belongs to it.
      if (subs.some((s) => ['running', 'ending', 'scheduled', 'suspended'].includes(subscriptionState(s, now()).status))) fail(409, 'PLAN_RUNNING');
      if (!unpaid.empty) fail(409, 'PAYMENT_PENDING');
      if (people.docs.some((d) => d.get('role') === 'lecturer')) fail(409, 'LECTURERS_REMAIN');
      if (!classes.empty) fail(409, 'CLASSES_REMAIN');
      if (!groups.empty) fail(409, 'WORKSPACES_REMAIN');

      // Admins first: if a later write fails, the college is still there and this can be run again.
      const admins = new Set([...(college.adminUids || []), ...people.docs.filter((d) => d.get('role') === 'collegeAdmin').map((d) => d.id)]);
      for (const uid of admins) {
        try {
          await applyRole({ auth, db, uid, role: 'student', collegeId: null, revoke: true });
        } catch (err) {
          if (err?.code !== 'auth/user-not-found') throw err;
        }
      }
      const batch = db.batch();
      for (const d of invites.docs) batch.delete(d.ref);
      if (college.emailDomain) {
        const domainRef = col('collegeDomains').doc(college.emailDomain);
        const held = await domainRef.get();
        if (held.exists && held.get('collegeId') === collegeId) batch.delete(domainRef);
      }
      batch.delete(col('colleges').doc(collegeId));
      batch.set(auditRef(), auditEntry(actor, 'Institution removed', {
        target: college.name,
        reason,
        details: { collegeId, admins: [...admins], invites: invites.size },
      }));
      await batch.commit();
      return { id: collegeId, removed: true, adminsMadeStudents: admins.size };
    },

    async appointCollegeAdmin(collegeId, { email, reason }, actor) {
      const college = await requireCollege(collegeId);
      let record;
      try {
        record = await auth.getUserByEmail(email);
      } catch (err) {
        if (err?.code === 'auth/user-not-found') fail(404, 'USER_NOT_FOUND');
        throw err;
      }
      if (record.uid === actor.uid) fail(403, 'CANNOT_CHANGE_OWN_ROLE');
      if (claimsToRole(record.customClaims).role === 'superAdmin') fail(403, 'SUPERADMIN_LOCKED');
      await applyRole({ auth, db, uid: record.uid, role: 'collegeAdmin', collegeId, revoke: true });
      const batch = db.batch();
      batch.update(col('colleges').doc(collegeId), { adminUids: FieldValue.arrayUnion(record.uid) });
      batch.set(auditRef(), auditEntry(actor, 'collegeAdmin appointed', { target: `${email} · ${college.name}`, reason, details: { uid: record.uid, collegeId } }));
      await batch.commit();
      return { uid: record.uid };
    },

    async setSuspended(uid, { suspended, reason }, actor) {
      if (uid === actor.uid) fail(403, 'CANNOT_SUSPEND_SELF');
      let record;
      try {
        record = await auth.getUser(uid);
      } catch (err) {
        if (err?.code === 'auth/user-not-found') fail(404, 'USER_NOT_FOUND');
        throw err;
      }
      if (claimsToRole(record.customClaims).role === 'superAdmin') fail(403, 'SUPERADMIN_LOCKED');
      await auth.updateUser(uid, { disabled: suspended });
      if (suspended) await auth.revokeRefreshTokens(uid);
      const batch = db.batch();
      batch.set(col('users').doc(uid), { suspended }, { merge: true });
      batch.set(auditRef(), auditEntry(actor, suspended ? 'Account suspended' : 'Account reactivated', { target: record.email || uid, reason, details: { uid }, collegeId: record.customClaims?.collegeId }));
      await batch.commit();
      return { uid, suspended };
    },

    /** PEER-45: someone lost their phone: turn their two-step sign-in off, after checking who they are. */
    async resetTwoStep(uid, { reason }, actor) {
      const who = await manageable(uid, actor);
      if (!(await resetTwoStep(auth, uid))) fail(409, 'NO_TWO_STEP');
      await auditRef().set(auditEntry(actor, 'Two-step sign-in reset', { target: who.email || uid, reason, details: { uid }, collegeId: who.collegeId }));
      return { uid, reset: true };
    },

    // ── accounts (PEER-35) ─────────────────────────────────────────────────────────────────
    // A super admin edits or deletes anyone but super admins and themselves; a college admin
    // only lecturers of their own college. Both are audited with who, what and why.

    async editAccount(uid, { name }, actor) {
      const who = await manageable(uid, actor);
      await auth.updateUser(uid, { displayName: name });
      const batch = db.batch();
      batch.set(col('users').doc(uid), { name }, { merge: true });
      batch.set(auditRef(), auditEntry(actor, 'Account edited', { target: who.email || uid, details: { uid, from: who.name || null, to: name }, collegeId: who.collegeId }));
      await batch.commit();
      return { uid, name };
    },

    /**
     * Delete an account for good: the person leaves every workspace's member and lecturer
     * lists, gives back any open invitation, and their profile and sign-in go.
     * Their handed-in work, reports and grades stay: they belong to the group and the lecturer.
     * Groups made for an assignment keep their students, so the course's places stay right.
     */
    async deleteAccount(uid, { reason, successorId }, actor) {
      const who = await manageable(uid, actor);
      return removeAccount(who, { reason, successorId }, actor);
    },

    /**
     * PEER-42: a student or lecturer deletes their own account, the same way an admin would. A
     * lecturer who owns classes or modules is refused (HAND_OVER_REQUIRED): their institution
     * admin chooses who takes over. Admins are removed by another admin, never by themselves.
     */
    async deleteOwnAccount(user) {
      if (user.role !== 'student' && user.role !== 'lecturer') fail(403, 'ADMIN_SELF_DELETE');
      const stored = await profile(user.uid);
      const who = { uid: user.uid, role: user.role, collegeId: user.collegeId ?? stored?.collegeId ?? null, email: user.email || stored?.email || null, name: stored?.name || null };
      return removeAccount(who, { reason: 'Deleted their own account' }, { ...user, name: who.name || user.email });
    },

    // ── college admin ──────────────────────────────────────────────────────────────────────

    async lecturers(collegeId) {
      const college = await requireCollege(collegeId);
      const [profiles, invitesSnap, { classDocs, courseDocs }] = await Promise.all([
        collegeLecturerProfiles(college),
        col('lecturerInvites').where('collegeId', '==', collegeId).get(),
        collegeTeachingDocs(collegeId),
      ]);
      const teachingBy = (uid) => ({
        classes: classDocs.filter((d) => (d.get('lecturerIds') || []).includes(uid)),
        courses: courseDocs.filter((d) => (d.get('lecturerIds') || []).includes(uid)),
      });
      const rows = profiles.map((p) => ({
        uid: p.uid,
        name: p.name || p.email || 'Lecturer',
        email: p.email || '',
        accountSince: toMillis(p.createdAt) ?? null, // PEER-36
        courses: teachingBy(p.uid).courses.length, // modules they teach (PEER-41; was groups)
        // PEER-41: leaving would leave a class or module without its lecturer.
        mustHandOver: needsSuccessor(p.uid, teachingBy(p.uid)),
      }));
      rows.sort((a, b) => a.name.localeCompare(b.name));
      const joined = new Set(rows.map((r) => r.email.toLowerCase()));
      const invites = invitesSnap.docs
        .filter((d) => (d.get('role') || 'lecturer') === 'lecturer') // PEER-52: a pilot also invites students
        .map((d) => ({ email: d.id, invitedAt: toMillis(d.get('invitedAt')), emailed: Boolean(d.get('emailed')), emailedAt: toMillis(d.get('emailedAt')) ?? null }))
        .filter((i) => !joined.has(i.email))
        .sort((a, b) => (b.invitedAt || 0) - (a.invitedAt || 0));
      return { lecturers: rows, invites };
    },

    async invite(collegeId, email, actor) {
      const college = await requireCollege(collegeId);
      if (college.emailDomain && !emailMatchesDomain(email, college.emailDomain)) fail(400, 'WRONG_DOMAIN');
      const account = await accountByEmail(email);
      const held = claimsToRole(account?.customClaims);
      if (held.role === 'superAdmin' || held.role === 'collegeAdmin') fail(409, 'IS_ADMIN');
      if (held.role === 'lecturer' && held.collegeId) fail(409, held.collegeId === collegeId ? 'ALREADY_LECTURER' : 'AT_ANOTHER_COLLEGE');

      const inviteRef = col('lecturerInvites').doc(email);
      await db.runTransaction(async (tx) => {
        const open = await tx.get(inviteRef);
        if (open.exists && open.get('collegeId') !== collegeId) fail(409, 'INVITED_ELSEWHERE');
        if (open.exists && (open.get('role') || 'lecturer') !== 'lecturer') fail(409, 'ALREADY_INVITED');
        tx.set(inviteRef, {
          email,
          role: 'lecturer',
          collegeId,
          collegeName: college.name,
          invitedAt: FieldValue.serverTimestamp(),
          invitedBy: actor.uid,
          emailed: false,
        });
        tx.set(auditRef(), auditEntry(actor, 'Lecturer invited', { target: `${email} · ${college.name}`, details: { collegeId } }));
      });
      const emailed = await sendInviteEmail(email, college, actor);
      // The invitation may be gone already if the lecturer was very quick.
      if (emailed) await inviteRef.update({ emailed: true, emailedAt: FieldValue.serverTimestamp() }).catch(() => {});
      return { email, emailed };
    },

    /** Send an open invitation's email again (PEER-36), for example when it went to spam. */
    async resendInvite(collegeId, email, actor) {
      const college = await requireCollege(collegeId);
      const ref = col('lecturerInvites').doc(email);
      const open = await ref.get();
      if (!open.exists || open.get('collegeId') !== collegeId) fail(404, 'NOT_FOUND');
      if (!mailer) fail(503, 'EMAIL_OFF');
      if (!(await sendInviteEmail(email, college, actor, open.get('role')))) fail(502, 'EMAIL_FAILED');
      const batch = db.batch();
      batch.update(ref, { emailed: true, emailedAt: FieldValue.serverTimestamp() });
      batch.set(auditRef(), auditEntry(actor, 'Invitation sent again', { target: `${email} · ${college.name}`, details: { collegeId } }));
      await batch.commit();
      return { email, emailed: true };
    },

    async withdrawInvite(collegeId, email, actor) {
      const college = await requireCollege(collegeId);
      const ref = col('lecturerInvites').doc(email);
      await db.runTransaction(async (tx) => {
        const open = await tx.get(ref);
        // A pilot's own admin was invited by a super admin, who takes that back by removing the pilot.
        if (!open.exists || open.get('collegeId') !== collegeId || open.get('role') === 'collegeAdmin') fail(404, 'NOT_FOUND');
        tx.delete(ref);
        tx.set(auditRef(), auditEntry(actor, 'Invitation withdrawn', { target: `${email} · ${college.name}`, details: { collegeId } }));
      });
      return { email };
    },

    /** The lecturer leaves the college: no seat, no lecturer role. Their classes stay. */
    async removeLecturer(collegeId, uid, actor, { successorId } = {}) {
      const college = await requireCollege(collegeId);
      const lecturer = await profile(uid);
      if (!lecturer || lecturer.role !== 'lecturer' || lecturer.collegeId !== collegeId) fail(404, 'LECTURER_NOT_FOUND');
      // PEER-41: as a free account they can't teach here, so their classes and modules move first.
      const [teaching, successor] = await Promise.all([teachingOf(db, uid, { collegeId }), successorFor(uid, successorId, collegeId)]);
      if (!successor && needsSuccessor(uid, teaching)) fail(409, 'HAND_OVER_REQUIRED');
      await commitAll([
        ...handOverWrites(uid, successor, teaching),
        (b) => b.set(auditRef(), auditEntry(actor, 'Lecturer removed', {
          target: `${lecturer.name || lecturer.email} · ${college.name}`,
          details: { uid, collegeId, ...(successor ? { handedTo: successor.uid, handedToName: successor.name, ...teachingCounts(teaching) } : {}) },
        })),
      ]);
      await applyRole({ auth, db, uid, role: 'student', revoke: true });
      return { uid };
    },

    /**
     * PEER-41: classes and modules still held by someone who is no longer a lecturer here (deleted
     * or removed before hand-over existed) go to one of the college's lecturers.
     */
    async handOverFormer(collegeId, uid, { successorId, reason }, actor) {
      const college = await requireCollege(collegeId);
      const held = await profile(uid);
      if (held?.role === 'lecturer' && held.collegeId === collegeId) fail(409, 'STILL_A_LECTURER');
      const [teaching, successor] = await Promise.all([teachingOf(db, uid, { collegeId }), successorFor(uid, successorId, collegeId)]);
      const counts = teachingCounts(teaching);
      if (!counts.classes && !counts.modules && !counts.groups) fail(404, 'NOTHING_TO_HAND_OVER');
      await commitAll([
        ...handOverWrites(uid, successor, teaching),
        (b) => b.set(auditRef(), auditEntry(actor, 'Teaching handed over', {
          target: `${held?.name || held?.email || 'A former lecturer'} → ${successor.name} · ${college.name}`,
          reason,
          details: { uid, collegeId, handedTo: successor.uid, handedToName: successor.name, ...counts },
        })),
      ]);
      return { uid, handedTo: successor.uid, ...counts };
    },

    /** Courses (workspaces) of the college's lecturers: names and counts only, never content or grades. */
    /** The college's classes with their lecturers, student count and modules (PEER-36). */
    async classes(collegeId) {
      const college = await requireCollege(collegeId);
      const [{ classDocs, courseDocs }, profiles] = await Promise.all([collegeTeachingDocs(collegeId), collegeLecturerProfiles(college)]);
      // PEER-41: people a class or module still names who are no longer lecturers here.
      const current = new Set(profiles.map((p) => p.uid));
      const former = new Map();
      const formerOf = (uid, name) => {
        if (!former.has(uid)) former.set(uid, { uid, name: name || '', classes: [], modules: [] });
        const f = former.get(uid);
        if (!f.name && name) f.name = name;
        return f;
      };
      const modules = new Map(classDocs.map((d) => [d.id, []]));
      for (const d of courseDocs) {
        const gone = (d.get('lecturerIds') || []).filter((id) => !current.has(id));
        gone.forEach((id) => formerOf(id, d.get('ownerId') === id ? d.get('lecturerName') : '').modules.push(`${d.get('code') || ''} ${d.get('title') || ''}`.trim()));
        modules.get(d.get('classId'))?.push({ id: d.id, code: d.get('code') || '', title: d.get('title') || 'Untitled', lecturer: d.get('lecturerName') || '', orphaned: gone.length > 0 });
      }
      for (const d of classDocs) {
        for (const l of d.get('lecturers') || []) if (!current.has(l.uid)) formerOf(l.uid, l.name).classes.push(d.get('name') || 'Class');
        for (const id of d.get('lecturerIds') || []) if (!current.has(id) && !former.get(id)?.classes.includes(d.get('name') || 'Class')) formerOf(id, '').classes.push(d.get('name') || 'Class');
      }
      const classes = classDocs
        .map((d) => ({
          id: d.id,
          name: d.get('name') || 'Class',
          lecturers: (d.get('lecturers') || []).map((l) => l.name || 'Lecturer'),
          orphaned: (d.get('lecturerIds') || []).some((id) => !current.has(id)),
          students: Number(d.get('studentCount')) || 0,
          createdAt: toMillis(d.get('createdAt')) ?? null,
          modules: modules.get(d.id).sort((a, b) => a.code.localeCompare(b.code) || a.title.localeCompare(b.title)),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const formerLecturers = [...former.values()].map((f) => ({ ...f, name: f.name || 'A deleted account' })).sort((a, b) => a.name.localeCompare(b.name));
      return { classes, students: classes.reduce((n, c) => n + c.students, 0), formerLecturers };
    },

    /** Audit entries about this college only, newest first (PEER-36), on the days chosen ("YYYY-MM-DD", UTC, both included). */
    async activity(collegeId, { from, to, max = 200 } = {}) {
      await requireCollege(collegeId);
      let found = col('auditLog').where('collegeIds', 'array-contains', collegeId);
      if (from) found = found.where('at', '>=', new Date(`${from}T00:00:00Z`));
      if (to) found = found.where('at', '<', new Date(Date.parse(`${to}T00:00:00Z`) + DAY_MS));
      const snap = await found.orderBy('at', 'desc').limit(max).get();
      return {
        entries: snap.docs.map((d) => ({
          id: d.id,
          at: toMillis(d.get('at')) ?? null,
          action: d.get('action') || '',
          target: d.get('target') || '',
          actorName: d.get('actorName') || 'Peerlytics',
          reason: d.get('reason') || '',
        })),
      };
    },

    async courses(collegeId) {
      const college = await requireCollege(collegeId);
      const [profiles, subs] = await Promise.all([collegeLecturerProfiles(college), subscriptionsOf(collegeId)]);
      // PEER-73: every lecturer is covered while the institution's subscription runs.
      const covered = subs.some((s) => isRunning(s, now()));
      const names = new Map(profiles.map((p) => [p.uid, p.name || p.email || 'Lecturer']));
      // PEER-41: the modules lecturers made in their classes, each with its assignments and groups;
      // workspaces that belong to no module are listed apart, so groups never pose as courses.
      const [{ classDocs, courseDocs }, groups] = await Promise.all([collegeTeachingDocs(collegeId), groupsOfLecturers(profiles.map((p) => p.uid))]);
      const classOf = new Map(classDocs.map((d) => [d.id, d]));
      const ids = courseDocs.map((d) => d.id);
      const [assignments, moduleGroups] = [[], []];
      for (const part of chunks(ids)) {
        const [a, g] = await Promise.all([col('assignments').where('courseId', 'in', part).get(), col('groups').where('courseId', 'in', part).get()]);
        assignments.push(...a.docs);
        moduleGroups.push(...g.docs);
      }
      const t = now();
      const modules = courseDocs
        .map((d) => {
          const lecturerIds = d.get('lecturerIds') || [];
          const own = lecturerIds.filter((id) => names.has(id));
          const mine = assignments.filter((a) => a.get('courseId') === d.id);
          const next = mine.map((a) => toMillis(a.get('deadline'))).filter((ms) => ms != null && ms > t).sort((x, y) => x - y)[0] ?? null;
          const grp = moduleGroups.filter((g) => g.get('courseId') === d.id);
          return {
            id: d.id,
            code: d.get('code') || '',
            title: d.get('title') || 'Untitled',
            className: classOf.get(d.get('classId'))?.get('name') || d.get('className') || '',
            lecturers: own.map((id) => names.get(id)),
            orphaned: lecturerIds.length === 0 || own.length < lecturerIds.length,
            students: Number(classOf.get(d.get('classId'))?.get('studentCount')) || 0,
            assignments: mine.length,
            groups: grp.length,
            handedIn: grp.filter((g) => (g.get('submittedToLecturers') || []).length > 0 || g.get('submitted') === true).length,
            nextDeadline: next,
            covered: covered && own.length > 0,
          };
        })
        .sort((a, b) => a.className.localeCompare(b.className) || a.code.localeCompare(b.code) || a.title.localeCompare(b.title));
      const workspaces = groups
        .filter((g) => !g.courseId && (!g.collegeId || g.collegeId === collegeId))
        .map((g) => {
          const own = (g.lecturerIds || []).filter((id) => names.has(id));
          return {
            id: g.id,
            name: g.name || 'Untitled',
            lecturers: own.map((id) => names.get(id)),
            students: (g.memberIds || []).length,
            deadline: toMillis(g.deadlineAt) ?? (g.deadline ? Date.parse(g.deadline) || null : null),
            covered: covered && own.length > 0,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return { modules, workspaces };
    },

    /**
     * PEER-73: AI-check words from one month to another (both included; this month when none is
     * given), by lecturer and by module, and the pool of the running (else the latest) subscription.
     */
    async usage(collegeId, { from = monthKey(now()), to = from } = {}) {
      const college = await requireCollege(collegeId);
      const keys = monthsBetween(from, to);
      const [snaps, profiles, subs, { courseDocs }] = await Promise.all([
        Promise.all(keys.map((key) => col('usage').doc(collegeId).collection('months').doc(key).get())),
        collegeLecturerProfiles(college),
        subscriptionsOf(collegeId),
        collegeTeachingDocs(collegeId),
      ]);
      const byMonth = snaps.map((snap, i) => {
        const d = snap.exists ? snap.data() : {};
        return { month: keys[i], words: d.words || 0, checked: d.checked || 0, unchecked: d.unchecked || 0, byLecturer: d.byLecturer || {}, byCourse: d.byCourse || {} };
      });
      const total = (key) => byMonth.reduce((sum, m) => sum + m[key], 0);
      const add = (key) => {
        const counts = new Map();
        for (const m of byMonth) for (const [id, n] of Object.entries(m[key])) if (n > 0) counts.set(id, (counts.get(id) || 0) + n);
        return counts;
      };
      const names = new Map(profiles.map((p) => [p.uid, p.name || p.email || 'Lecturer']));
      const courseNames = new Map(courseDocs.map((d) => [d.id, [d.get('code'), d.get('title')].filter(Boolean).join(' · ') || 'Module']));
      const byLecturer = [...add('byLecturer')].map(([uid, words]) => ({ uid, name: names.get(uid) || 'Former lecturer', words })).sort((x, y) => y.words - x.words);
      const byCourse = [...add('byCourse')].map(([id, words]) => ({ id, name: courseNames.get(id) || 'Deleted module', words })).sort((x, y) => y.words - x.words);
      const at = now();
      const sub = subs.find((s) => isRunning(s, at)) || subs.find((s) => s.status !== 'cancelled') || null;
      return {
        from,
        to,
        words: total('words'),
        checked: total('checked'),
        unchecked: total('unchecked'),
        byMonth, // with each month's words per lecturer and module, for the Usage filters
        byLecturer,
        byCourse,
        subscription: sub ? subscriptionSummary(sub, at) : null,
      };
    },

    async overview(collegeId) {
      const [lect, use, { modules }, unpaid] = await Promise.all([
        this.lecturers(collegeId),
        this.usage(collegeId),
        this.courses(collegeId),
        col('invoices').where('collegeId', '==', collegeId).where('status', '==', 'unpaid').get(),
      ]);
      return {
        lecturers: lect.lecturers.length,
        courses: modules.length,
        wordsThisMonth: use.words,
        subscription: use.subscription,
        unpaidInvoices: unpaid.size,
      };
    },
  };
}
