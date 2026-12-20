// Workspaces people make for themselves. Firestore rules can't count documents, so the limit for
// free accounts is kept here and clients can't create groups/{id} directly.
// Workspaces for an assignment are made in courses/workspaces.js and don't count.
import { FieldValue } from 'firebase-admin/firestore';
import { FREE_PEOPLE, FREE_WORKSPACES, PAID_PEOPLE } from '../../../src/utils/billing.js';
import { lecturerCovered } from '../billing/meter.js';

export class WorkspaceError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** @returns {Promise<object>} the new workspace, with dates as ISO strings */
export async function createWorkspace({ db, user, name, deadline = null, now = Date.now() }) {
  if (deadline && new Date(deadline).getTime() <= now) throw new WorkspaceError(400, 'DEADLINE_IN_PAST');
  const covered = await lecturerCovered(db, user, now);
  const ref = db.collection('groups').doc();
  const userRef = db.collection('users').doc(user.uid);
  const teaches = user.role === 'lecturer';
  const group = {
    id: ref.id,
    name,
    ownerId: user.uid,
    maxPeople: covered ? PAID_PEOPLE : FREE_PEOPLE,
    collegeId: covered ? user.collegeId : null, // set: the group can submit, see submissions/store.js
    createdDate: new Date(now).toISOString(),
    deadline,
    locked: false,
    memberIds: teaches ? [] : [user.uid],
    lecturerIds: teaches ? [user.uid] : [],
    submittedToLecturers: [],
  };
  await db.runTransaction(async (tx) => {
    // Read inside the transaction, so two requests at once can't both take the last place.
    const [own, profile] = await Promise.all([
      tx.get(db.collection('groups').where('ownerId', '==', user.uid)),
      tx.get(userRef),
    ]);
    if (!covered && own.size >= FREE_WORKSPACES) throw new WorkspaceError(409, 'FREE_LIMIT');
    tx.create(ref, { ...group, deadlineAt: deadline ? new Date(deadline) : null, createdAt: FieldValue.serverTimestamp() });
    if (!profile.exists || !profile.get('groupId')) tx.set(userRef, { groupId: ref.id }, { merge: true });
    if (!teaches) {
      tx.set(db.collection('analytics').doc(ref.id).collection('members').doc(user.uid), {
        uid: user.uid,
        name: (profile.exists && profile.get('name')) || user.email || 'Student',
        role: 'student',
        edits: 0,
        timeSpent: 0,
        taskCompletion: 0,
        difficulty: 1,
        contributions: [0, 0, 0, 0, 0, 0],
        heatmap: [0, 0, 0, 0, 0, 0, 0],
      });
    }
  });
  return group;
}
