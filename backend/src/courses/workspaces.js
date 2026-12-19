// The Firestore side of a module group: the live workspace (groups/{id}) students write in, the
// class shown on a student's profile, and the grades lecturers save.
import { FieldValue } from 'firebase-admin/firestore';
import { inbox, notice } from '../notifications/notice.js';
import { maskGroup, namerFor } from '../../../src/utils/anonymous.js';

/**
 * An empty workspace for one group of an assignment. Clients can't change who is in it
 * (firestore.rules): students take a place and lecturers move them through the store.
 */
export function createGroupWorkspace(tx, db, { id, name, number, course, assignment, individual = false }) {
  const data = {
    id,
    name,
    groupNumber: number,
    createdDate: new Date().toISOString(),
    deadline: assignment.deadline,
    deadlineAt: new Date(assignment.deadline), // what firestore.rules and the deadline job compare with
    locked: false,
    memberIds: [],
    memberNames: {},
    maxPeople: individual ? 1 : assignment.groupSize,
    individual,
    lecturerIds: course.lecturerIds,
    submittedToLecturers: [],
    createdAt: FieldValue.serverTimestamp(),
    assignmentId: assignment.id,
    assignmentTitle: assignment.title,
    courseId: assignment.courseId,
    courseCode: course.code,
    className: course.className,
    collegeId: assignment.collegeId,
    // PEER-43: the weights the browser uses for the suggested grade (Tasks part). Server-only.
    rubric: assignment.rubric ?? null,
    // PEER-50: { min, max } words, shown to the group while it writes. Server-only.
    wordGoal: assignment.wordGoal ?? null,
    // PEER-65: names hidden from lecturers from hand-in until grades are released. Server-only.
    anonymousMarking: assignment.anonymousMarking !== false,
  };
  tx.create(db.collection('groups').doc(id), data);
  return data;
}

/** The id of a student's own workspace for an individual assignment: one each, found again on a retry. */
export const ownWorkspaceId = (assignmentId, uid) => `own-${assignmentId}-${uid}`;

const contribution = (db, groupId, uid) => db.collection('analytics').doc(groupId).collection('members').doc(uid);

/**
 * Put one student in `to` and take them out of `from` (either may be null), both
 * { ref, data }. `movedBy` is the lecturer, whose student is then told. Reads come first, then
 * `beforeWrites` (to create `to` in the same transaction), then the writes.
 */
export async function moveMember(tx, db, { student, from, to, movedBy = null, beforeWrites = () => {} }) {
  const userRef = db.collection('users').doc(student.uid);
  const [profile, had, has] = await Promise.all([
    tx.get(userRef),
    from ? tx.get(contribution(db, from.ref.id, student.uid)) : null,
    to ? tx.get(contribution(db, to.ref.id, student.uid)) : null,
  ]);
  beforeWrites();
  if (from) {
    tx.update(from.ref, {
      memberIds: from.data.memberIds.filter((id) => id !== student.uid),
      [`memberNames.${student.uid}`]: FieldValue.delete(),
    });
    // Keep the record of anyone who did work there.
    if (had.exists && !had.get('edits') && !had.get('timeSpent')) tx.delete(had.ref);
  }
  if (to) {
    tx.update(to.ref, { memberIds: [...to.data.memberIds, student.uid], [`memberNames.${student.uid}`]: student.name });
    if (!has.exists) {
      tx.set(has.ref, {
        uid: student.uid,
        name: student.name,
        role: 'student',
        edits: 0,
        timeSpent: 0,
        taskCompletion: 0,
        difficulty: 1,
        contributions: [0, 0, 0, 0, 0, 0],
        heatmap: [0, 0, 0, 0, 0, 0, 0],
      });
    }
  }
  const current = profile.exists ? profile.get('groupId') : null;
  if (to && (!current || current === from?.ref.id)) tx.set(userRef, { groupId: to.ref.id }, { merge: true });
  if (!to && from && current === from.ref.id) tx.set(userRef, { groupId: null }, { merge: true });
  if (to && movedBy) {
    tx.set(inbox(db, student.uid).doc(), notice({
      type: 'moved',
      message: `put you in "${to.data.name}" for ${to.data.courseCode}: ${to.data.assignmentTitle}`,
      actor: movedBy,
      link: { view: 'workspace', groupId: to.ref.id },
    }));
  }
}

const isoOf = (at) => {
  const date = typeof at?.toDate === 'function' ? at.toDate() : at instanceof Date ? at : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

/**
 * One row per member and group: the grade a lecturer saved, or null. Students get only their own.
 * PEER-57: lecturers also get what the grade export needs (group, hand-in, suggested grade, override).
 * PEER-59: a student's grade stays null with `released: false` until the lecturer releases the group's grades.
 */
export async function readGrades(db, groups, viewer) {
  const perGroup = await Promise.all(
    groups.map(async (g) => {
      const saved = new Map();
      let released = true;
      let nameOf = (_uid, name) => name;
      let groupName = g.name || '';
      if (viewer.role === 'lecturer') {
        const [snap, group] = await Promise.all([
          db.collection('groups').doc(g.id).collection('grades').get(),
          db.collection('groups').doc(g.id).get(),
        ]);
        snap.docs.forEach((d) => saved.set(d.id, d.data()));
        // PEER-65: while marked anonymously, lecturers get labels, never names.
        const doc = group.data() || {};
        const data = {
          id: g.id,
          ...doc,
          memberIds: [...new Set([...(doc.memberIds || []), ...g.members.map((m) => m.uid)])],
          memberNames: { ...Object.fromEntries(g.members.map((m) => [m.uid, m.name])), ...(doc.memberNames || {}) },
        };
        nameOf = namerFor(data);
        groupName = maskGroup(data).name ?? groupName;
      } else if (g.members.some((m) => m.uid === viewer.uid)) {
        const group = await db.collection('groups').doc(g.id).get();
        released = group.get('gradesReleased') !== false;
        if (!released) return [{ id: `${g.id}:${viewer.uid}`, studentName: g.members.find((m) => m.uid === viewer.uid).name, assignmentTitle: g.assignmentTitle, grade: null, released: false }];
        const own = await db.collection('groups').doc(g.id).collection('grades').doc(viewer.uid).get();
        if (own.exists) saved.set(viewer.uid, own.data());
      }
      return g.members
        .filter((m) => viewer.role === 'lecturer' || m.uid === viewer.uid)
        .map((m) => {
          const record = saved.get(m.uid) || {};
          const grade = typeof record.grade === 'number' ? record.grade : null;
          const row = { id: `${g.id}:${m.uid}`, studentName: nameOf(m.uid, m.name), assignmentTitle: g.assignmentTitle, grade };
          if (viewer.role !== 'lecturer') return { ...row, released };
          return {
            ...row,
            groupName: g.individual ? '' : groupName,
            submitted: g.status === 'submitted',
            suggestedGrade: grade != null && typeof record.suggestedGrade === 'number' ? record.suggestedGrade : null,
            overridden: grade != null && record.isOverride === true,
            overrideReason: grade != null && record.isOverride === true ? String(record.overrideReason || '') : '',
            gradedBy: grade != null ? String(record.lecturerName || '') : '',
            gradedAt: grade != null ? isoOf(record.updatedAt) : null,
          };
        });
    })
  );
  return perGroup.flat();
}

/** Lecturer reports group students by users/{uid}.classSection, so keep it equal to the class. */
export async function mirrorClass(db, uid, name) {
  await db.collection('users').doc(uid).set({ classSection: name }, { merge: true });
}
