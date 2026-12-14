// Who a new account becomes. Nobody chooses a role: a verified address that a college admin
// invited becomes a lecturer of that college, and everyone else gets a free (student) account.
// Only the exact invited address counts. Students have college addresses too, so the part after
// the @ says nothing about who teaches.
//
//   lecturerInvites/{email} { email, collegeId, collegeName, invitedAt, invitedBy, emailed }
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
  return { email: id, collegeId: snap.get('collegeId'), collegeName: snap.get('collegeName') || '' };
}

async function becomeLecturer({ auth, db, user, invite }) {
  // The role first: if a later write fails, the invitation is still there and can be used again.
  await applyRole({ auth, db, uid: user.uid, role: 'lecturer', collegeId: invite.collegeId });
  const batch = db.batch();
  batch.delete(db.collection('lecturerInvites').doc(invite.email));
  batch.set(db.collection('auditLog').doc(), {
    at: FieldValue.serverTimestamp(),
    actorUid: user.uid,
    actorName: invite.email,
    action: 'Lecturer joined',
    target: `${invite.email} · ${invite.collegeName}`,
    reason: '',
    details: { uid: user.uid, collegeId: invite.collegeId },
    collegeIds: collegeIdsOf(invite.collegeId), // PEER-36
  });
  await batch.commit();
  return { role: 'lecturer', collegeId: invite.collegeId, collegeName: invite.collegeName };
}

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
  if (invite) return becomeLecturer({ auth, db, user, invite });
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
  return becomeLecturer({ auth, db, user, invite });
}
