// Workspaces people make for themselves. Assignment workspaces are made in courses/workspaces.js.
import { FieldValue } from 'firebase-admin/firestore';
import { FREE_PEOPLE, PAID_PEOPLE } from '../../../src/utils/billing.js';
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
  const covered = await lecturerCovered(db, user, now);
  const savedDeadline = covered ? deadline : null;
  if (savedDeadline && new Date(savedDeadline).getTime() <= now) throw new WorkspaceError(400, 'DEADLINE_IN_PAST');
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
    deadline: savedDeadline,
    locked: false,
    memberIds: teaches ? [] : [user.uid],
    lecturerIds: teaches ? [user.uid] : [],
    submittedToLecturers: [],
  };
  await db.runTransaction(async (tx) => {
    const profile = await tx.get(userRef);
    tx.create(ref, { ...group, deadlineAt: savedDeadline ? new Date(savedDeadline) : null, createdAt: FieldValue.serverTimestamp() });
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

/** Remove a legacy date from a personal free workspace so it behaves like an ordinary document. */
export async function clearPersonalWorkspaceDeadline({ db, user, workspaceId }) {
  const ref = db.collection('groups').doc(workspaceId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new WorkspaceError(404, 'WORKSPACE_NOT_FOUND');
    const group = snap.data();
    const canAccess = group.ownerId === user.uid || (group.memberIds || []).includes(user.uid) || (group.lecturerIds || []).includes(user.uid);
    if (!canAccess) throw new WorkspaceError(403, 'FORBIDDEN');
    if (group.assignmentId || group.collegeId) throw new WorkspaceError(409, 'NOT_PERSONAL_WORKSPACE');
    if (group.submission || (group.submittedToLecturers || []).length) throw new WorkspaceError(409, 'WORKSPACE_SUBMITTED');
    tx.update(ref, {
      deadline: null,
      deadlineAt: null,
      locked: false,
      lockedAt: FieldValue.delete(),
      lockedBy: FieldValue.delete(),
      lockedDeadline: FieldValue.delete(),
      autoSubmit: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ok: true };
  });
}
