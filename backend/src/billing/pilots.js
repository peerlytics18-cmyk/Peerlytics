// Pilot testing (PEER-52). A pilot is an ordinary institution with `pilot: true` and a free plan,
// so everything works as it does for a paying one. Two things are different:
//
//   - its admin can also add students by email address (lecturerInvites/{email} with role 'student');
//     who was added is kept in colleges/{id}/students/{uid}, which no client can write
//   - removing it removes everything under it: classes, modules, assignments, workspaces, handed-in
//     work, subscriptions and invoices, and the accounts of its admins, lecturers and students
//
// Accounts that existed before the pilot only leave it and stay as free accounts, unless the super
// admin asks for those too. An account that belongs to another institution is never deleted. The
// audit log is write-once and stays.
import { FieldPath, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { DAY_MS, toMillis } from '../../../src/utils/billing.js';
import { applyRole, claimsToRole } from '../auth/roles.js';
import { deleteFeedback } from '../feedback/routes.js';
import { journalDeletes } from './journals.js';

export const PILOT_PLAN = { id: 'pilot', name: 'Pilot test' };
const classNameKey = (collegeId, ownerId, name) => `${collegeId ? `c:${collegeId}` : `u:${ownerId}`}|${name}`;

export function pilotMethods({ db, auth, fail, auditRef, auditEntry, now, makeCollege, requireCollege, accountByEmail, sendInviteEmail, commitAll, removeAccount }) {
  const col = (name) => db.collection(name);
  const inviteRef = (email) => col('lecturerInvites').doc(email);
  const studentsOf = (collegeId) => col('colleges').doc(collegeId).collection('students');

  async function requirePilot(collegeId) {
    const college = await requireCollege(collegeId);
    if (college.pilot !== true) fail(409, 'NOT_PILOT');
    return college;
  }

  async function emailInvite(email, college, actor, role) {
    const emailed = await sendInviteEmail(email, college, actor, role);
    if (emailed) await inviteRef(email).update({ emailed: true, emailedAt: FieldValue.serverTimestamp() }).catch(() => {});
    return emailed;
  }

  const classesOf = async (collegeId) => (await col('classes').where('collegeId', '==', collegeId).get()).docs;

  /** Everyone in the pilot: those it added, its classes' students, and students in its groups. */
  async function peopleOf(collegeId, classDocs, groupDocs) {
    const [users, added, ...members] = await Promise.all([
      col('users').where('collegeId', '==', collegeId).get(),
      studentsOf(collegeId).get(),
      ...classDocs.map((c) => c.ref.collection('members').where('role', '==', 'student').get()),
    ]);
    const staff = users.docs.map((d) => ({ uid: d.id, role: d.get('role'), name: d.get('name') || '', email: d.get('email') || '' }));
    const students = new Map();
    const put = (uid, data) => students.set(uid, { ...students.get(uid), ...data, uid });
    for (const g of groupDocs) {
      const teachers = new Set(g.get('lecturerIds') || []);
      for (const uid of g.get('memberIds') || []) if (!teachers.has(uid)) put(uid, { name: g.get('memberNames')?.[uid] || '' });
    }
    classDocs.forEach((c, i) => members[i].docs.forEach((d) => put(d.id, { name: d.get('name') || '', email: d.get('email') || '', classId: c.id, className: c.get('name') || '', joinedAt: toMillis(d.get('joinedAt')) ?? null })));
    for (const d of added.docs) put(d.id, { name: d.get('name') || '', email: d.get('email') || '', added: true, joinedAt: toMillis(d.get('joinedAt')) ?? null });
    return {
      admins: staff.filter((p) => p.role === 'collegeAdmin'),
      lecturers: staff.filter((p) => p.role === 'lecturer'),
      students: [...students.values()],
    };
  }

  const groupsOf = async (collegeId) => (await col('groups').where('collegeId', '==', collegeId).get()).docs;

  /** Documents whose id starts with `prefix`. */
  const withPrefix = (name, prefix) =>
    col(name).where(FieldPath.documentId(), '>=', prefix).where(FieldPath.documentId(), '<', `${prefix}`).get();

  /** A workspace with its documents, live text, handed-in work and reports. */
  async function wipeGroup(groupId) {
    const found = await Promise.all([
      col('documents').where('groupId', '==', groupId).get(),
      col('reports').where('groupId', '==', groupId).get(),
      col('submissions').where('workspaceId', '==', groupId).get(),
      withPrefix('collabDocs', `group:${groupId}:`),
      withPrefix('collabAuthors', `group:${groupId}:`),
      withPrefix('remindersSent', `${groupId}_`),
    ]);
    await commitAll(found.flatMap((s) => s.docs).map((d) => (b) => b.delete(d.ref)));
    await db.recursiveDelete(col('analytics').doc(groupId));
    await db.recursiveDelete(col('groups').doc(groupId));
  }

  async function wipeClass(c) {
    const courses = (await col('courses').where('classId', '==', c.id).get()).docs;
    const assignments = (await col('assignments').where('classId', '==', c.id).get()).docs;
    for (const a of assignments) {
      const groups = (await col('groups').where('assignmentId', '==', a.id).get()).docs;
      for (const g of groups) await wipeGroup(g.id);
      if (a.get('joinCode')) await col('joinCodes').doc(a.get('joinCode')).delete();
      await db.recursiveDelete(a.ref);
    }
    for (const m of courses) await db.recursiveDelete(m.ref);
    const members = (await c.ref.collection('members').where('role', '==', 'student').get()).docs;
    await commitAll([
      ...members.map((d) => (b) => b.delete(col('studentClasses').doc(d.id))),
      ...[c.get('joinCode'), c.get('lecturerCode')].filter(Boolean).map((code) => (b) => b.delete(col('joinCodes').doc(code))),
      (b) => b.delete(col('classNames').doc(classNameKey(c.get('collegeId'), c.get('ownerId'), c.get('name')))),
    ]);
    await db.recursiveDelete(c.ref);
  }

  /** { uid, name, email } for a list; the sign-in account fills in what the profile lacks. */
  async function named(list) {
    const lacking = list.filter((p) => !p.name || !p.email).map(({ uid }) => ({ uid }));
    const records = new Map();
    for (let i = 0; i < lacking.length; i += 100) {
      for (const r of (await auth.getUsers(lacking.slice(i, i + 100))).users) records.set(r.uid, r);
    }
    return list.map((p) => {
      const email = p.email || records.get(p.uid)?.email || '';
      return { uid: p.uid, name: p.name || records.get(p.uid)?.displayName || email || 'No name', email };
    });
  }

  async function authRecord(uid) {
    try {
      return await auth.getUser(uid);
    } catch (err) {
      if (err?.code === 'auth/user-not-found') return null;
      throw err;
    }
  }

  /** Does this account belong somewhere else: another institution, or a class of one? */
  async function belongsElsewhere(uid, role, theirCollege, collegeId) {
    if (role === 'superAdmin' || (theirCollege && theirCollege !== collegeId)) return true;
    const place = await col('studentClasses').doc(uid).get();
    if (!place.exists) return false;
    const klass = await col('classes').doc(place.get('classId')).get();
    return klass.exists && klass.get('collegeId') !== collegeId;
  }

  return {
    // ── super admin ────────────────────────────────────────────────────────────────────────

    /** An institution, its free plan and the invitation for its admin, together. */
    async createPilot({ name, type, email, seats, wordsPerStudent, days }, actor) {
      const account = await accountByEmail(email);
      const held = claimsToRole(account?.customClaims);
      if (held.role === 'superAdmin' || held.role === 'collegeAdmin') fail(409, 'IS_ADMIN');
      if (held.role === 'lecturer' && held.collegeId) fail(409, 'AT_ANOTHER_COLLEGE');
      const at = now();
      const ref = col('colleges').doc();
      await db.runTransaction(async (tx) => {
        if ((await tx.get(inviteRef(email))).exists) fail(409, 'ALREADY_INVITED');
        await makeCollege(tx, ref, { name, type }, actor);
        tx.update(ref, { pilot: true, pilotStartedAt: Timestamp.fromMillis(at) });
        // PEER-73: a free semester subscription, paid by nobody, with its own word pool.
        tx.create(col('subscriptions').doc(), {
          kind: 'semester',
          collegeId: ref.id,
          collegeName: name,
          plan: { ...PILOT_PLAN, pricePerStudent: 0, wordsPerStudent, extraPer1000: null, maxStudents: null },
          seats,
          startsAt: Timestamp.fromMillis(at),
          endsAt: Timestamp.fromMillis(at + days * DAY_MS),
          status: 'active',
          wordsTotal: seats * wordsPerStudent,
          wordsUsed: 0,
          wordsReserved: 0,
          studentsCounted: 0,
          warned: { near: false, full: false },
          source: 'pilot',
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.create(inviteRef(email), { email, role: 'collegeAdmin', collegeId: ref.id, collegeName: name, invitedAt: FieldValue.serverTimestamp(), invitedBy: actor.uid, emailed: false });
        tx.create(auditRef(), auditEntry(actor, 'Pilot started', { target: `${name} · ${email}`, details: { collegeId: ref.id, seats, wordsPerStudent, days } }));
      });
      return { id: ref.id, email, emailed: await emailInvite(email, { name }, actor, 'collegeAdmin') };
    },

    /** Every pilot with its people and what removing it would delete, in numbers. */
    async pilots() {
      const found = (await col('colleges').where('pilot', '==', true).get()).docs;
      const rows = await Promise.all(
        found.map(async (c) => {
          const [subs, classDocs, groupDocs, invites, invoices] = await Promise.all([
            col('subscriptions').where('collegeId', '==', c.id).get(),
            classesOf(c.id),
            groupsOf(c.id),
            col('lecturerInvites').where('collegeId', '==', c.id).get(),
            col('invoices').where('collegeId', '==', c.id).get(),
          ]);
          const sub = subs.docs.find((d) => d.get('source') === 'pilot');
          const people = await peopleOf(c.id, classDocs, groupDocs);
          const [admins, lecturers, students] = await Promise.all([named(people.admins), named(people.lecturers), named(people.students)]);
          return {
            id: c.id,
            name: c.get('name') || '',
            startedAt: toMillis(c.get('pilotStartedAt')) ?? null,
            endsAt: sub ? toMillis(sub.get('endsAt')) : null,
            stopped: !sub || ['suspended', 'cancelled', 'expired'].includes(sub.get('status')),
            admins,
            invited: invites.docs.map((d) => ({ email: d.id, role: d.get('role') || 'lecturer', emailed: Boolean(d.get('emailed')) })),
            lecturers,
            students,
            classes: classDocs.length,
            workspaces: groupDocs.length,
            payments: invoices.size,
          };
        })
      );
      return { pilots: rows.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)) };
    },

    /**
     * End a pilot and delete everything under it. The institution itself goes last, so when a step
     * fails the pilot is still listed and this can be run again for what is left.
     */
    async removePilot(collegeId, { reason, everyone = false }, actor) {
      const college = await requirePilot(collegeId);
      const startedAt = toMillis(college.pilotStartedAt) ?? Infinity;
      const [classDocs, groupDocs] = await Promise.all([classesOf(collegeId), groupsOf(collegeId)]);
      const people = await peopleOf(collegeId, classDocs, groupDocs);

      // Decide who goes before anything is deleted: the classes say who belongs elsewhere.
      const [gone, freed] = [[], []];
      for (const p of [...people.students, ...people.lecturers, ...people.admins]) {
        if (p.uid === actor.uid) continue;
        const record = await authRecord(p.uid);
        const profile = await col('users').doc(p.uid).get();
        const claims = claimsToRole(record?.customClaims);
        const who = {
          uid: p.uid,
          role: claims.role ?? (profile.exists ? profile.get('role') : null) ?? null,
          collegeId: claims.collegeId ?? (profile.exists ? profile.get('collegeId') : null) ?? null,
          email: record?.email || p.email || null,
          name: p.name || null,
        };
        // Firebase keeps whole seconds.
        const isNew = !record || Date.parse(record.metadata.creationTime) >= Math.floor(startedAt / 1000) * 1000;
        const elsewhere = await belongsElsewhere(p.uid, who.role, who.collegeId, collegeId);
        (!elsewhere && (isNew || everyone) ? gone : freed).push({ ...who, elsewhere });
      }

      const goneIds = new Set(gone.map((p) => p.uid));
      const wiped = new Set(groupDocs.map((g) => g.id));
      for (const c of classDocs) await wipeClass(c);
      for (const g of groupDocs) await wipeGroup(g.id);

      for (const p of gone) {
        // Their own free workspaces, when nobody who stays is in them.
        const own = new Map();
        for (const q of [col('groups').where('memberIds', 'array-contains', p.uid), col('groups').where('ownerId', '==', p.uid)]) {
          for (const d of (await q.get()).docs) own.set(d.id, d);
        }
        for (const g of own.values()) {
          if ([...(g.get('memberIds') || []), ...(g.get('lecturerIds') || [])].every((uid) => goneIds.has(uid))) {
            await wipeGroup(g.id);
            wiped.add(g.id);
          }
        }
        await col('collegeRequests').doc(p.uid).delete();
        try {
          await removeAccount(p, { reason: `Pilot removed: ${reason}` }, actor);
        } catch (err) {
          if (err?.code !== 'auth/user-not-found') throw err; // its sign-in went in an earlier try
        }
      }
      for (const p of freed) {
        if (!p.elsewhere && p.role && p.role !== 'student') await applyRole({ auth, db, uid: p.uid, role: 'student', revoke: true });
        const ref = col('users').doc(p.uid);
        const profile = await ref.get();
        if (profile.exists && wiped.has(profile.get('groupId'))) await ref.update({ groupId: null });
      }

      const [invites, payments, subs, aiUsage] = await Promise.all([
        col('lecturerInvites').where('collegeId', '==', collegeId).get(),
        col('invoices').where('collegeId', '==', collegeId).get(),
        col('subscriptions').where('collegeId', '==', collegeId).get(),
        col('aiUsage').where('collegeId', '==', collegeId).get(), // PEER-74; the month totals stay
      ]);
      for (const d of subs.docs) await db.recursiveDelete(d.ref); // with its students and reservations
      await db.recursiveDelete(col('usage').doc(collegeId));
      await deleteFeedback(db, 'collegeId', collegeId); // PEER-54
      const domain = college.emailDomain ? col('collegeDomains').doc(college.emailDomain) : null;
      const held = domain && (await domain.get());
      const counts = { accounts: gone.length, keptAccounts: freed.length, classes: classDocs.length, workspaces: wiped.size, payments: payments.size };
      await commitAll([
        ...[...invites.docs, ...payments.docs, ...aiUsage.docs].map((d) => (b) => b.delete(d.ref)),
        ...journalDeletes(db, payments.docs), // PEER-72
        ...(held?.exists && held.get('collegeId') === collegeId ? [(b) => b.delete(domain)] : []),
        (b) => b.set(auditRef(), auditEntry(actor, 'Pilot removed', { target: college.name, reason, details: { collegeId, everyone, ...counts } })),
      ]);
      await db.recursiveDelete(col('colleges').doc(collegeId));
      return { id: collegeId, removed: true, ...counts };
    },

    /**
     * PEER-73: delete the billing records of the model before word pools: old plans, subscriptions,
     * payments and their journal keys, lecturer seats, check counters and paid one-document checks.
     * All of them were tests. The audit log stays.
     */
    async clearLegacy({ reason }, actor) {
      const counts = { plans: 0, subscriptions: 0, payments: 0, seats: 0, counters: 0, checks: 0 };
      const [plans, subs, payments, seats, checks] = await Promise.all([
        col('plans').get(),
        col('subscriptions').get(),
        col('payments').get(),
        db.collectionGroup('seats').get(),
        db.collectionGroup('aiChecks').get(),
      ]);
      const oldPlans = plans.docs.filter((d) => d.get('pricePerStudent') == null);
      const oldSubs = subs.docs.filter((d) => d.get('kind') !== 'semester');
      counts.plans = oldPlans.length;
      counts.subscriptions = oldSubs.length;
      counts.payments = payments.size;
      counts.seats = seats.size;
      counts.checks = checks.size;
      for (const usage of await col('usage').listDocuments()) {
        for (const name of ['periods', 'years']) {
          const part = usage.collection(name);
          if (!(await part.limit(1).get()).empty) {
            counts.counters += 1;
            await db.recursiveDelete(part);
          }
        }
      }
      for (const d of oldSubs) await db.recursiveDelete(d.ref);
      await commitAll([
        ...[...oldPlans, ...payments.docs, ...seats.docs, ...checks.docs].map((d) => (b) => b.delete(d.ref)),
        ...journalDeletes(db, payments.docs),
        (b) => b.set(col('paymentSettings').doc('current'), { graceDays: FieldValue.delete(), checkPrice: FieldValue.delete(), paymentApps: FieldValue.delete(), verificationMessage: FieldValue.delete() }, { merge: true }),
        (b) => b.set(auditRef(), auditEntry(actor, 'Old billing records deleted', { target: Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(' · '), reason, details: counts })),
      ]);
      return counts;
    },

    // ── the pilot's own admin: students ────────────────────────────────────────────────────

    async students(collegeId) {
      const college = await requireCollege(collegeId);
      const classDocs = await classesOf(collegeId);
      const [{ students }, invites] = await Promise.all([
        peopleOf(collegeId, classDocs, []),
        col('lecturerInvites').where('collegeId', '==', collegeId).get(),
      ]);
      const names = new Map(classDocs.map((c) => [c.id, c.get('name') || 'Class']));
      return {
        pilot: college.pilot === true,
        classes: [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
        students: students
          .map((s) => ({ uid: s.uid, name: s.name || s.email || 'Student', email: s.email || '', className: s.className || '', joinedAt: s.joinedAt ?? null }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        invites: invites.docs
          .filter((d) => d.get('role') === 'student')
          .map((d) => ({ email: d.id, className: names.get(d.get('classId')) || '', invitedAt: toMillis(d.get('invitedAt')) ?? null, emailed: Boolean(d.get('emailed')) }))
          .sort((a, b) => (b.invitedAt || 0) - (a.invitedAt || 0)),
      };
    },

    async inviteStudent(collegeId, { email, classId = null }, actor) {
      const college = await requirePilot(collegeId);
      const account = await accountByEmail(email);
      const { role } = claimsToRole(account?.customClaims);
      if (role === 'superAdmin' || role === 'collegeAdmin') fail(409, 'IS_ADMIN');
      if (role === 'lecturer') fail(409, 'NOT_A_STUDENT');
      if (account && (await studentsOf(collegeId).doc(account.uid).get()).exists) fail(409, 'ALREADY_STUDENT');
      if (classId) {
        const klass = await col('classes').doc(classId).get();
        if (!klass.exists || klass.get('collegeId') !== collegeId) fail(404, 'CLASS_NOT_FOUND');
      }
      await db.runTransaction(async (tx) => {
        const open = await tx.get(inviteRef(email));
        if (open.exists) fail(409, open.get('collegeId') === collegeId ? 'ALREADY_INVITED' : 'INVITED_ELSEWHERE');
        tx.create(inviteRef(email), { email, role: 'student', classId, collegeId, collegeName: college.name, invitedAt: FieldValue.serverTimestamp(), invitedBy: actor.uid, emailed: false });
        tx.create(auditRef(), auditEntry(actor, 'Student invited', { target: `${email} · ${college.name}`, details: { collegeId, classId } }));
      });
      return { email, emailed: await emailInvite(email, college, actor, 'student') };
    },

    /** PEER-54: a CSV list; each row is added or refused on its own, in order. */
    async inviteStudents(collegeId, rows, actor) {
      await requirePilot(collegeId);
      const results = [];
      const seen = new Set();
      for (const row of rows) {
        const email = row.email.toLowerCase();
        if (seen.has(email)) { results.push({ email, ok: false, code: 'DUPLICATE' }); continue; }
        seen.add(email);
        try {
          const out = await this.inviteStudent(collegeId, { email, classId: row.classId ?? null }, actor);
          results.push({ email, ok: true, emailed: out.emailed });
        } catch (err) {
          if (!err?.status || err.status >= 500) throw err;
          results.push({ email, ok: false, code: err.code });
        }
      }
      return { added: results.filter((r) => r.ok).length, results };
    },

    /** The student leaves the pilot and its class; their account and work stay until it is removed. */
    async removeStudent(collegeId, uid, actor) {
      const college = await requirePilot(collegeId);
      return db.runTransaction(async (tx) => {
        const ref = studentsOf(collegeId).doc(uid);
        const placeRef = col('studentClasses').doc(uid);
        const [added, place] = await Promise.all([tx.get(ref), tx.get(placeRef)]);
        const klass = place.exists ? await tx.get(col('classes').doc(place.get('classId'))) : null;
        const here = klass?.exists && klass.get('collegeId') === collegeId;
        const member = here ? await tx.get(klass.ref.collection('members').doc(uid)) : null;
        if (!added.exists && !here) fail(404, 'STUDENT_NOT_FOUND');
        if (here) {
          tx.update(klass.ref, { studentCount: Math.max(0, (klass.get('studentCount') || 0) - 1) });
          tx.delete(member.ref);
          tx.delete(placeRef);
        }
        if (added.exists) tx.delete(ref);
        const name = added.get('name') || member?.get('name') || uid;
        tx.set(auditRef(), auditEntry(actor, 'Student removed', { target: `${name} · ${college.name}`, details: { uid, collegeId } }));
        return { uid };
      });
    },
  };
}
