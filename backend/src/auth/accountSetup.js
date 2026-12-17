// Who a new account becomes. Nobody chooses a role: a verified address that a college admin
// invited becomes a lecturer of that college, and everyone else gets a free (student) account.
// PEER-52: for a pilot, an invitation can also be for its admin or for a student (`role`).
// Only the exact invited address counts. Students have college addresses too, so the part after
// the @ says nothing about who teaches.
//
//   lecturerInvites/{email} { email, role, collegeId, collegeName, classId, invitedAt, invitedBy, emailed }
import { FieldValue } from 'firebase-admin/firestore';
import { applyRole, claimsToRole } from './roles.js';
import { collegeIdsOf } from '../billing/auditColleges.js';

const key = (email) => String(email || '').trim().toLowerCase();

export class SetupError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** The open invitation for this signed-in user, or null. Unverified addresses have none. */
export async function findInvite(db, { email, emailVerified }) {
  const id = key(email);
  if (!emailVerified || !id || id.includes('/')) return null;
  const snap = await db.collection('lecturerInvites').doc(id).get();
  if (!snap.exists) return null;
  return {
    email: id,
    role: snap.get('role') || 'lecturer', // invitations from before PEER-52 have no role
    collegeId: snap.get('collegeId'),
    collegeName: snap.get('collegeName') || '',
    classId: snap.get('classId') || null,
  };
}

/** A student added to a pilot: noted there, and put in the class chosen for them, if any. */
async function joinAsStudent({ auth, db, user, invite, current }) {
  if (!current.role) await applyRole({ auth, db, uid: user.uid, role: 'student' });
  const college = db.collection('colleges').doc(invite.collegeId);
  const inviteRef = db.collection('lecturerInvites').doc(invite.email);
  const placeRef = db.collection('studentClasses').doc(user.uid);
  const classRef = invite.classId ? db.collection('classes').doc(invite.classId) : null;
  await db.runTransaction(async (tx) => {
    const [open, profile, place, klass] = await Promise.all([
      tx.get(inviteRef),
      tx.get(db.collection('users').doc(user.uid)),
      tx.get(placeRef),
      classRef ? tx.get(classRef) : null,
    ]);
    if (!open.exists) throw new SetupError(404, 'INVITE_NOT_FOUND');
    const name = (profile.exists && profile.get('name')) || invite.email.split('@')[0];
    tx.set(college.collection('students').doc(user.uid), { name, email: invite.email, joinedAt: FieldValue.serverTimestamp() });
    // A student is in one class. Someone who already has one stays there.
    if (klass?.exists && klass.get('collegeId') === invite.collegeId && !place.exists) {
      tx.create(placeRef, { classId: classRef.id });
      tx.update(classRef, { studentCount: (klass.get('studentCount') || 0) + 1 });
      tx.set(classRef.collection('members').doc(user.uid), { name, email: invite.email, role: 'student', joinedAt: FieldValue.serverTimestamp() });
    }
    tx.delete(inviteRef);
    tx.set(db.collection('auditLog').doc(), joinedEntry({ user, invite, action: 'Student joined' }));
  });
  return { role: 'student', collegeId: null, collegeName: invite.collegeName };
}

const joinedEntry = ({ user, invite, action }) => ({
  at: FieldValue.serverTimestamp(),
  actorUid: user.uid,
  actorName: invite.email,
  action,
  target: `${invite.email} · ${invite.collegeName}`,
  reason: '',
  details: { uid: user.uid, collegeId: invite.collegeId },
  collegeIds: collegeIdsOf(invite.collegeId), // PEER-36
});

async function joinAsStaff({ auth, db, user, invite }) {
  const { role } = invite;
  // The role first: if a later write fails, the invitation is still there and can be used again.
  await applyRole({ auth, db, uid: user.uid, role, collegeId: invite.collegeId });
  const batch = db.batch();
  batch.delete(db.collection('lecturerInvites').doc(invite.email));
  if (role === 'collegeAdmin') batch.update(db.collection('colleges').doc(invite.collegeId), { adminUids: FieldValue.arrayUnion(user.uid) });
  batch.set(db.collection('auditLog').doc(), joinedEntry({ user, invite, action: role === 'collegeAdmin' ? 'Institution admin joined' : 'Lecturer joined' }));
  await batch.commit();
  return { role, collegeId: invite.collegeId, collegeName: invite.collegeName };
}

const join = (input) => (input.invite.role === 'student' ? joinAsStudent(input) : joinAsStaff(input));

/** Give a new account its role. Safe to call again: an account that has a role keeps it. */
export async function setupAccount({ auth, db, user }) {
  // The caller's token may predate a role set elsewhere, so read the live record.
  const current = claimsToRole((await auth.getUser(user.uid)).customClaims);
  if (current.role) return current;
  if (!user.emailVerified) throw new SetupError(403, 'EMAIL_NOT_VERIFIED');

  // Accounts from before custom claims carry a role in users/{uid} that only the backend wrote.
  const profile = await db.collection('users').doc(user.uid).get();
  const mirrored = profile.exists ? profile.get('role') : null;
  if (mirrored && mirrored !== 'student') throw new SetupError(409, 'ROLE_ALREADY_SET');

  const invite = await findInvite(db, user);
  if (invite) return join({ auth, db, user, invite, current });
  await applyRole({ auth, db, uid: user.uid, role: 'student' });
  return { role: 'student', collegeId: null };
}

/** Someone who already has an account says yes to an invitation. */
export async function acceptInvite({ auth, db, user }) {
  const current = claimsToRole((await auth.getUser(user.uid)).customClaims);
  if (current.role === 'superAdmin' || current.role === 'collegeAdmin') throw new SetupError(403, 'FORBIDDEN');
  const invite = await findInvite(db, user);
  if (!invite) throw new SetupError(404, 'INVITE_NOT_FOUND');
  if (current.role === 'lecturer' && current.collegeId && current.collegeId !== invite.collegeId) {
    throw new SetupError(409, 'AT_ANOTHER_COLLEGE');
  }
  if (invite.role === 'student' && current.role === 'lecturer') throw new SetupError(409, 'NOT_A_STUDENT');
  return join({ auth, db, user, invite, current });
}
