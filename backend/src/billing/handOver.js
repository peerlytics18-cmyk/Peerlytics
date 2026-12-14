// PEER-41: what a lecturer teaches, and handing it to another lecturer when they leave.
// Classes and modules keep their lecturer's uid (ownerId, lecturerIds), so deleting or removing a
// lecturer without this left classes and modules nobody could open, edit or delete.
import { FieldValue } from 'firebase-admin/firestore';

/**
 * Everything `uid` teaches: classes, modules and assignment groups. With `collegeId`, only
 * those of that institution (an account that no longer exists has no college to go by).
 */
export async function teachingOf(db, uid, { collegeId = null } = {}) {
  const col = (name) => db.collection(name);
  const [classSnap, courseSnap, groupSnap] = await Promise.all([
    col('classes').where('lecturerIds', 'array-contains', uid).get(),
    col('courses').where('lecturerIds', 'array-contains', uid).get(),
    col('groups').where('lecturerIds', 'array-contains', uid).get(),
  ]);
  const classes = classSnap.docs.filter((d) => !collegeId || d.get('collegeId') === collegeId);
  const classIds = new Set(classes.map((d) => d.id));
  const courses = courseSnap.docs.filter((d) => !collegeId || classIds.has(d.get('classId')));
  const groups = groupSnap.docs.filter((d) => !collegeId || d.get('collegeId') === collegeId);
  return { classes, courses, groups };
}

/**
 * The lecturer who takes over: { uid, name, email }; null when none was named; false when the
 * one named can't (not an active lecturer of `collegeId`, or the leaving person themselves).
 */
export async function findSuccessor(db, uid, successorId, collegeId) {
  if (!successorId) return null;
  if (successorId === uid || !collegeId) return false;
  const snap = await db.collection('users').doc(successorId).get();
  const p = snap.exists ? { name: snap.get('name'), email: snap.get('email'), role: snap.get('role'), collegeId: snap.get('collegeId'), suspended: snap.get('suspended') } : null;
  if (!p || p.role !== 'lecturer' || p.collegeId !== collegeId || p.suspended) return false;
  return { uid: successorId, name: p.name || p.email || 'Lecturer', email: p.email || null };
}

/** True when leaving would leave a class or module without its owner or without any lecturer. */
export function needsSuccessor(uid, { classes, courses }) {
  return [...classes, ...courses].some((d) => d.get('ownerId') === uid || (d.get('lecturerIds') || []).every((id) => id === uid));
}

const swap = (ids, uid, successor) => {
  const rest = (ids || []).filter((id) => id !== uid);
  return successor && !rest.includes(successor) ? [...rest, successor] : rest;
};

/**
 * Batch writes (functions of a batch) that take `uid` off what they teach and, with a
 * `successor` ({ uid, name, email }), give it to them: ownership, lecturer lists, class
 * membership and the groups' lecturer and hand-in lists. Without one, uid is only taken off.
 */
export function handOverWrites(uid, successor, { classes, courses, groups }) {
  const to = successor?.uid || null;
  const writes = [];
  for (const c of classes) {
    const lecturerIds = swap(c.get('lecturerIds'), uid, to);
    const lecturers = (c.get('lecturers') || []).filter((l) => l.uid !== uid);
    if (to && !lecturers.some((l) => l.uid === to)) lecturers.push({ uid: to, name: successor.name });
    const wasThere = (c.get('lecturerIds') || []).includes(to);
    writes.push((b) => b.update(c.ref, { lecturerIds, lecturers, ...(c.get('ownerId') === uid && to ? { ownerId: to } : {}), updatedAt: FieldValue.serverTimestamp() }));
    writes.push((b) => b.delete(c.ref.collection('members').doc(uid)));
    if (to && !wasThere) {
      writes.push((b) =>
        b.set(c.ref.collection('members').doc(to), { name: successor.name, email: successor.email || null, role: 'lecturer', joinedAt: FieldValue.serverTimestamp() })
      );
    }
  }
  for (const m of courses) {
    const owner = m.get('ownerId') === uid;
    writes.push((b) =>
      b.update(m.ref, {
        lecturerIds: swap(m.get('lecturerIds'), uid, to),
        ...(owner && to ? { ownerId: to, lecturerName: successor.name } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      })
    );
  }
  for (const g of groups) {
    const handedIn = (g.get('submittedToLecturers') || []).includes(uid);
    writes.push((b) =>
      b.update(g.ref, {
        lecturerIds: swap(g.get('lecturerIds'), uid, to),
        ...(handedIn || g.get('submittedToLecturers') ? { submittedToLecturers: swap(g.get('submittedToLecturers'), uid, handedIn ? to : null) } : {}),
      })
    );
  }
  return writes;
}

/** Counts for the audit entry and the reply. */
export const teachingCounts = ({ classes, courses, groups }) => ({ classes: classes.length, modules: courses.length, groups: groups.length });
