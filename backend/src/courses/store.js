// Classes, modules (courses), announcements, assignments and the "taken" records in Firestore
// (docs/firestore-model.md). Clients can't read any of these, so access is checked here:
//   - a student reaches the modules of their one class;
//   - a lecturer reaches the classes they joined, and only the modules they teach.
// Anything that must be unique is a document whose id is the thing being taken, read and written
// in the same transaction, so two requests can't both get it.
import { randomUUID } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { MAX_GROUPS, toMillis } from '../../../src/utils/billing.js';
import { collegeIdsOf } from '../billing/auditColleges.js';
import { lecturerCovered, takeStudentSeats } from '../billing/meter.js';
import { newCode } from './schemas.js';
import { createGroupWorkspace, moveMember, ownWorkspaceId } from './workspaces.js';

export class CourseError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const fail = (status, code) => {
  throw new CourseError(status, code);
};
const iso = (value) => new Date(toMillis(value)).toISOString();
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }); // Group 2 before Group 10
const CODE = /^[A-HJKMNP-Z2-9]{8}$/;
// One 1IT per college; without a college, one per lecturer.
const classNameKey = (collegeId, ownerId, name) => `${collegeId ? `c:${collegeId}` : `u:${ownerId}`}|${name}`;
const displayName = ({ name, email }) => String(name || email?.split('@')[0] || 'User').trim().slice(0, 100) || 'User';
// A Firestore transaction takes 500 writes; leave room for the change itself and the audit entry.
export const MAX_COPY_WRITES = 450;

const assignmentView = (id, a, teaches) => ({
  id,
  title: a.title,
  brief: a.brief,
  deadline: iso(a.deadline),
  rubric: a.rubric,
  wordGoal: a.wordGoal ?? null,
  anonymousMarking: a.anonymousMarking !== false, // PEER-65: on unless turned off
  individual: Boolean(a.individual),
  groupCount: a.groupCount,
  groupSize: a.groupSize,
  joinOpen: a.joinOpen,
  ...(a.terminatedAt ? { terminated: true } : {}),
  ...(teaches ? { joinCode: a.joinCode } : {}), // only its lecturers get the code
});

const groupView = (id, g) => ({
  id,
  name: g.name,
  assignmentId: g.assignmentId,
  assignmentTitle: g.assignmentTitle,
  individual: Boolean(g.individual),
  status: g.submittedToLecturers.length > 0 ? 'submitted' : g.locked === true ? 'locked' : 'open',
  members: g.memberIds.map((uid) => ({ uid, name: g.memberNames[uid] || 'User' })).sort(byName),
});

/**
 * @param {FirebaseFirestore.Firestore} db
 * @param {{ now?: () => number, covered?: (user: object) => Promise<boolean> }} deps
 *   covered: may this lecturer use a running plan (billing/coverage.js)?
 */
export function createCourseStore(db, { now = Date.now, covered = (user) => lecturerCovered(db, user, now()) } = {}) {
  const col = (name) => db.collection(name);
  const classRef = (id) => col('classes').doc(id);
  const courseRef = (id) => col('courses').doc(id);
  const assignmentRef = (id) => col('assignments').doc(id);
  const classOfStudent = (uid) => col('studentClasses').doc(uid);

  const classView = (id, c, uid) => ({
    id,
    name: c.name,
    lecturerNames: c.lecturers.map((l) => l.name),
    studentCount: c.studentCount,
    archived: Boolean(c.archivedAt),
    // Only lecturers of the class get its codes.
    ...(c.lecturerIds.includes(uid) && !c.archivedAt
      ? { joinCode: c.joinCode, lecturerCode: c.lecturerCode, joinEnabled: c.joinEnabled, isOwner: c.ownerId === uid }
      : { isOwner: c.ownerId === uid }),
  });

  const memberDoc = (user, role) => ({ name: displayName(user), email: user.email ?? null, role, joinedAt: FieldValue.serverTimestamp() });

  /** The class, when `uid` is a lecturer in it (404 otherwise, so ids can't be probed). */
  async function teachingClass(reader, classId, uid) {
    const snap = await reader.get(classRef(classId));
    if (!snap.exists || !snap.get('lecturerIds').includes(uid)) fail(404, 'CLASS_NOT_FOUND');
    return snap.data();
  }

  async function teachingCourse(reader, courseId, uid) {
    const snap = await reader.get(courseRef(courseId));
    if (!snap.exists || !snap.get('lecturerIds').includes(uid)) fail(404, 'COURSE_NOT_FOUND');
    return snap.data();
  }

  /** A completed assignment has passed its deadline and every occupied group was handed in
   * and had grades released. Empty groups do not hold the module open. */
  async function courseComplete(reader, courseId) {
    const [assignments, groups] = await Promise.all([
      reader.get(col('assignments').where('courseId', '==', courseId)),
      reader.get(col('groups').where('courseId', '==', courseId)),
    ]);
    const byAssignment = new Map();
    for (const group of groups.docs) {
      const key = group.get('assignmentId');
      byAssignment.set(key, [...(byAssignment.get(key) || []), group.data()]);
    }
    return assignments.docs.every((assignment) => {
      if (toMillis(assignment.get('deadline')) > now()) return false;
      return (byAssignment.get(assignment.id) || []).every((group) => {
        const hasMembers = (group.memberIds || []).length > 0;
        const wasSubmitted = (group.submittedToLecturers || []).length > 0;
        return (!hasMembers && !wasSubmitted) || (wasSubmitted && group.gradesReleased === true);
      });
    });
  }

  async function classComplete(reader, classId) {
    const courses = await reader.get(col('courses').where('classId', '==', classId));
    const checks = await Promise.all(courses.docs.map((course) => courseComplete(reader, course.id)));
    return checks.every(Boolean);
  }

  async function canSeeCourse(reader, course, uid) {
    if (course.lecturerIds.includes(uid)) return true;
    const mine = await reader.get(classOfStudent(uid));
    return mine.exists && mine.get('classId') === course.classId;
  }

  /** The assignment and its course, when `uid` teaches it. */
  async function teachingAssignment(reader, assignmentId, uid) {
    const snap = await reader.get(assignmentRef(assignmentId));
    const course = snap.exists ? await reader.get(courseRef(snap.get('courseId'))) : null;
    if (!course?.exists || !course.get('lecturerIds').includes(uid)) fail(404, 'ASSIGNMENT_NOT_FOUND');
    if (course.get('archivedAt')) fail(409, 'COURSE_ARCHIVED');
    return { a: snap.data(), course: course.data() };
  }

  /** One group of this assignment as { ref, data }. */
  async function groupFor(tx, assignmentId, groupId) {
    const ref = col('groups').doc(groupId);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('assignmentId') !== assignmentId) fail(404, 'GROUP_NOT_FOUND');
    return { ref, data: snap.data() };
  }

  const isLocked = (group) => group.locked === true || toMillis(group.deadlineAt) <= now();

  /** PEER-37: deletions are kept in the audit log, tagged with the college so its admin sees them. */
  const audit = (tx, user, action, { target, details = {} }) =>
    tx.set(col('auditLog').doc(), {
      collegeIds: collegeIdsOf(user.collegeId, details.collegeId),
      at: FieldValue.serverTimestamp(),
      actorUid: user.uid,
      actorName: displayName(user),
      action,
      target,
      reason: '',
      details,
    });

  /** Copies of a name kept on other documents are changed in the same transaction, within its write limit. */
  const tooMany = (n) => n > MAX_COPY_WRITES && fail(409, 'TOO_MANY_TO_UPDATE');

  const direct = { get: (ref) => ref.get() };

  /** joinGroup for individual work: the student's own workspace, made once and found again after. */
  async function startOwnWork(tx, user, assignmentId, a, place, placeRef) {
    const id = ownWorkspaceId(assignmentId, user.uid);
    if (place.exists) return groupView(id, (await groupFor(tx, assignmentId, place.get('groupId'))).data);
    if (!a.joinOpen) fail(409, 'GROUPS_CLOSED');
    if (toMillis(a.deadline) <= now()) fail(409, 'DEADLINE_PASSED');
    const course = await tx.get(courseRef(a.courseId));
    if (!course.exists) fail(404, 'ASSIGNMENT_NOT_FOUND');
    if (course.get('archivedAt')) fail(409, 'COURSE_ARCHIVED');
    const takePlace = a.collegeId ? await takeStudentSeats(tx, db, { collegeId: a.collegeId, uids: [user.uid], now: now() }) : () => {};
    if (!takePlace) fail(409, 'STUDENT_LIMIT');
    const student = { uid: user.uid, name: displayName(user) };
    const ref = col('groups').doc(id);
    let data = null;
    await moveMember(tx, db, {
      student,
      from: null,
      // Made empty first, then the student is put in it, all in this transaction.
      to: { ref, data: { memberIds: [], memberNames: {} } },
      beforeWrites: () => {
        data = createGroupWorkspace(tx, db, { id, name: student.name, number: 0, course: course.data(), individual: true, assignment: { ...a, id: assignmentId, deadline: iso(a.deadline) } });
      },
    });
    takePlace();
    tx.create(placeRef, { groupId: id });
    return groupView(id, { ...data, memberIds: [student.uid], memberNames: { [student.uid]: student.name } });
  }

  async function courseView(id, c) {
    const next = await col('assignments')
      .where('courseId', '==', id)
      .where('deadline', '>', Timestamp.fromMillis(now()))
      .orderBy('deadline')
      .limit(1)
      .get();
    return {
      id,
      code: c.code,
      title: c.title,
      description: c.description,
      classId: c.classId,
      className: c.className,
      lecturerName: c.lecturerName,
      nextAssignment: next.empty ? null : { title: next.docs[0].get('title'), deadline: iso(next.docs[0].get('deadline')) },
      archived: Boolean(c.archivedAt),
    };
  }

  return {
    async listClasses(uid) {
      const [teaching, mine] = await Promise.all([
        col('classes').where('lecturerIds', 'array-contains', uid).get(),
        classOfStudent(uid).get(),
      ]);
      const snaps = [...teaching.docs];
      if (mine.exists) snaps.push(await classRef(mine.get('classId')).get());
      const views = await Promise.all(snaps.filter((s) => s.exists).map(async (s) => ({
        ...classView(s.id, s.data(), uid),
        ...(s.get('ownerId') === uid ? { canArchive: !s.get('archivedAt') && await classComplete(direct, s.id) } : {}),
      })));
      return views.sort(byName);
    },

    async createClass(user, { name, collegeRef }) {
      const id = randomUUID();
      const nameRef = col('classNames').doc(classNameKey(collegeRef, user.uid, name));
      const data = {
        name,
        collegeId: collegeRef ?? null,
        ownerId: user.uid,
        joinCode: newCode(),
        lecturerCode: newCode(),
        joinEnabled: true,
        lecturerIds: [user.uid],
        lecturers: [{ uid: user.uid, name: displayName(user) }],
        studentCount: 0,
      };
      await db.runTransaction(async (tx) => {
        if ((await tx.get(nameRef)).exists) fail(409, 'CLASS_NAME_TAKEN');
        tx.create(nameRef, { classId: id });
        // `create` fails if a code is already used, however unlikely.
        tx.create(col('joinCodes').doc(data.joinCode), { classId: id, role: 'student' });
        tx.create(col('joinCodes').doc(data.lecturerCode), { classId: id, role: 'lecturer' });
        tx.create(classRef(id), { ...data, createdAt: FieldValue.serverTimestamp() });
        tx.set(classRef(id).collection('members').doc(user.uid), memberDoc(user, 'lecturer'));
      });
      return { ...classView(id, data, user.uid), canArchive: true };
    },

    /** Students use the student code, lecturers the lecturer code. Joining twice is harmless. */
    async joinClass(user, code) {
      if (!CODE.test(code)) fail(404, 'JOIN_CODE_INVALID');
      return db.runTransaction(async (tx) => {
        const found = await tx.get(col('joinCodes').doc(code));
        if (!found.exists || !found.get('classId') || found.get('role') !== user.role) fail(404, 'JOIN_CODE_INVALID');
        const ref = classRef(found.get('classId'));
        const memberRef = ref.collection('members').doc(user.uid);
        const [snap, member, mine] = await Promise.all([tx.get(ref), tx.get(memberRef), tx.get(classOfStudent(user.uid))]);
        const c = snap.data();
        if (!member.exists) {
          if (!c.joinEnabled) fail(409, 'JOINING_CLOSED');
          if (user.role === 'student') {
            if (mine.exists) fail(409, 'ALREADY_IN_CLASS');
            tx.create(classOfStudent(user.uid), { classId: ref.id });
            c.studentCount += 1;
            tx.update(ref, { studentCount: c.studentCount });
          } else {
            c.lecturerIds = [...c.lecturerIds, user.uid];
            c.lecturers = [...c.lecturers, { uid: user.uid, name: displayName(user) }];
            tx.update(ref, { lecturerIds: c.lecturerIds, lecturers: c.lecturers });
          }
          tx.create(memberRef, memberDoc(user, user.role));
        }
        return classView(ref.id, c, user.uid);
      });
    },

    /** What a code opens: a class (which is joined) or an assignment (whose groups are shown). */
    async useCode(user, code) {
      if (!CODE.test(code)) fail(404, 'JOIN_CODE_INVALID');
      const found = await col('joinCodes').doc(code).get();
      const assignmentId = found.exists ? found.get('assignmentId') : null;
      if (!assignmentId) return { kind: 'class', ...(await this.joinClass(user, code)) };
      if (user.role !== 'student') fail(404, 'JOIN_CODE_INVALID');
      const [snap, groups] = await Promise.all([
        assignmentRef(assignmentId).get(),
        col('groups').where('assignmentId', '==', assignmentId).get(),
      ]);
      const a = snap.data();
      return {
        kind: 'assignment',
        ...assignmentView(assignmentId, a, false),
        courseCode: a.courseCode,
        groups: groups.docs
          .filter((d) => !a.individual || d.get('memberIds').includes(user.uid))
          .map((d) => groupView(d.id, d.data()))
          .sort(byName),
      };
    },

    async updateClass(uid, classId, { joinEnabled, newCodes }) {
      return db.runTransaction(async (tx) => {
        const c = await teachingClass(tx, classId, uid);
        if (c.archivedAt) fail(409, 'CLASS_ARCHIVED');
        const change = {};
        if (joinEnabled !== undefined) change.joinEnabled = joinEnabled;
        if (newCodes) {
          Object.assign(change, { joinCode: newCode(), lecturerCode: newCode() });
          tx.delete(col('joinCodes').doc(c.joinCode));
          tx.delete(col('joinCodes').doc(c.lecturerCode));
          tx.create(col('joinCodes').doc(change.joinCode), { classId, role: 'student' });
          tx.create(col('joinCodes').doc(change.lecturerCode), { classId, role: 'lecturer' });
        }
        tx.update(classRef(classId), change);
        return classView(classId, { ...c, ...change }, uid);
      });
    },

    /** Delete a class and its modules when none of them contains assignments. */
    async deleteClass(uid, classId) {
      const coursesToClean = await db.runTransaction(async (tx) => {
        const c = await teachingClass(tx, classId, uid);
        if (c.ownerId !== uid) fail(403, 'FORBIDDEN');
        const [modules, members] = await Promise.all([
          tx.get(col('courses').where('classId', '==', classId)),
          tx.get(classRef(classId).collection('members')),
        ]);
        const assignments = await tx.get(col('assignments').where('classId', '==', classId).limit(1));
        if (!assignments.empty) fail(409, 'CLASS_NOT_EMPTY');
        // Older assignments may only have a courseId. Check each module as well.
        for (const m of modules.docs) {
          const found = await tx.get(col('assignments').where('courseId', '==', m.id).limit(1));
          if (!found.empty) fail(409, 'CLASS_NOT_EMPTY');
        }
        tooMany(modules.size + members.size * 3);
        const places = await Promise.all(members.docs.filter((m) => m.get('role') === 'student').map((m) => tx.get(classOfStudent(m.id))));
        for (const place of places) {
          if (place.exists && place.get('classId') === classId) {
            tx.delete(place.ref);
            tx.set(col('users').doc(place.id), { classSection: '' }, { merge: true });
          }
        }
        for (const m of members.docs) tx.delete(m.ref);
        for (const m of modules.docs) tx.delete(m.ref);
        tx.delete(col('classNames').doc(classNameKey(c.collegeId, c.ownerId, c.name)));
        tx.delete(col('joinCodes').doc(c.joinCode));
        tx.delete(col('joinCodes').doc(c.lecturerCode));
        tx.delete(classRef(classId));
        audit(tx, { uid, name: c.lecturers.find((l) => l.uid === uid)?.name, collegeId: c.collegeId }, 'Class deleted', {
          target: c.name, details: { classId, collegeId: c.collegeId ?? null, modules: modules.size, members: members.size },
        });
        return modules.docs.map((m) => m.ref);
      });
      // Firestore does not delete subcollections with their parent documents.
      await Promise.all(coursesToClean.map((ref) => db.recursiveDelete(ref.collection('announcements'))));
    },

    /** Archive a completed class and its modules. Historical assignment data stays in Firestore. */
    async archiveClass(user, classId) {
      await db.runTransaction(async (tx) => {
        const c = await teachingClass(tx, classId, user.uid);
        if (c.ownerId !== user.uid) fail(403, 'FORBIDDEN');
        if (c.archivedAt) fail(409, 'CLASS_ARCHIVED');
        const courses = await tx.get(col('courses').where('classId', '==', classId));
        if (courses.size > MAX_COPY_WRITES) fail(409, 'TOO_MANY_TO_UPDATE');
        const ready = await Promise.all(courses.docs.map((course) => courseComplete(tx, course.id)));
        if (!ready.every(Boolean)) fail(409, 'ASSIGNMENTS_NOT_COMPLETE');
        const archivedAt = FieldValue.serverTimestamp();
        courses.docs.filter((course) => !course.get('archivedAt')).forEach((course) => tx.update(course.ref, {
          archivedAt, archivedBy: user.uid, archivedByClass: classId,
        }));
        tx.update(classRef(classId), {
          archivedAt, archivedBy: user.uid, archiveJoinEnabled: c.joinEnabled, joinEnabled: false,
        });
        tx.delete(col('joinCodes').doc(c.joinCode));
        tx.delete(col('joinCodes').doc(c.lecturerCode));
        audit(tx, user, 'Class archived', { target: c.name, details: { classId, courses: courses.size, collegeId: c.collegeId ?? null } });
      });
    },

    async restoreClass(user, classId) {
      await db.runTransaction(async (tx) => {
        const c = await teachingClass(tx, classId, user.uid);
        if (c.ownerId !== user.uid) fail(403, 'FORBIDDEN');
        if (!c.archivedAt) fail(409, 'CLASS_NOT_ARCHIVED');
        const courses = await tx.get(col('courses').where('classId', '==', classId));
        const codes = { joinCode: newCode(), lecturerCode: newCode() };
        tx.update(classRef(classId), {
          archivedAt: FieldValue.delete(), archivedBy: FieldValue.delete(), archiveJoinEnabled: FieldValue.delete(),
          joinEnabled: c.archiveJoinEnabled === true, ...codes,
        });
        tx.create(col('joinCodes').doc(codes.joinCode), { classId, role: 'student' });
        tx.create(col('joinCodes').doc(codes.lecturerCode), { classId, role: 'lecturer' });
        courses.docs.filter((course) => course.get('archivedByClass') === classId).forEach((course) => tx.update(course.ref, {
          archivedAt: FieldValue.delete(), archivedBy: FieldValue.delete(), archivedByClass: FieldValue.delete(),
        }));
        audit(tx, user, 'Class restored', { target: c.name, details: { classId, collegeId: c.collegeId ?? null } });
      });
    },

    async listClassMembers(uid, classId) {
      await teachingClass(direct, classId, uid);
      const snap = await classRef(classId).collection('members').get();
      return snap.docs
        .map((d) => ({ uid: d.id, name: d.get('name'), email: d.get('email'), role: d.get('role') }))
        .sort((a, b) => a.role.localeCompare(b.role) || byName(a, b));
    },

    /** Any lecturer of the class may remove a student; a lecturer leaves by removing themselves. */
    async removeClassMember(uid, classId, memberId) {
      return db.runTransaction(async (tx) => {
        const c = await teachingClass(tx, classId, uid);
        const memberRef = classRef(classId).collection('members').doc(memberId);
        const member = await tx.get(memberRef);
        if (!member.exists) fail(404, 'MEMBER_NOT_FOUND');
        const role = member.get('role');
        if (role === 'lecturer') {
          if (memberId === c.ownerId) fail(409, 'CLASS_OWNER_STAYS');
          if (uid !== memberId && uid !== c.ownerId) fail(403, 'FORBIDDEN');
          const modules = await tx.get(col('courses').where('classId', '==', classId));
          if (modules.docs.some((m) => m.get('lecturerIds').includes(memberId))) fail(409, 'TEACHES_MODULES');
          tx.update(classRef(classId), {
            lecturerIds: c.lecturerIds.filter((id) => id !== memberId),
            lecturers: c.lecturers.filter((l) => l.uid !== memberId),
          });
        } else {
          tx.update(classRef(classId), { studentCount: c.studentCount - 1 });
          tx.delete(classOfStudent(memberId));
        }
        tx.delete(memberRef);
        return { role };
      });
    },

    /**
     * PEER-43: a student leaves their class themselves. Their groups and handed-in work stay, as
     * when the lecturer removes them; they can join another class with its code.
     */
    async leaveClass(uid, classId) {
      return db.runTransaction(async (tx) => {
        const [mine, klass] = await Promise.all([tx.get(classOfStudent(uid)), tx.get(classRef(classId))]);
        if (!mine.exists || mine.get('classId') !== classId || !klass.exists) fail(404, 'CLASS_NOT_FOUND');
        tx.update(classRef(classId), { studentCount: Math.max(0, (klass.get('studentCount') || 0) - 1) });
        tx.delete(classOfStudent(uid));
        tx.delete(classRef(classId).collection('members').doc(uid));
        return { ok: true };
      });
    },

    async listCourses(uid) {
      const [teaching, mine] = await Promise.all([
        col('courses').where('lecturerIds', 'array-contains', uid).get(),
        classOfStudent(uid).get(),
      ]);
      const studying = mine.exists ? (await col('courses').where('classId', '==', mine.get('classId')).get()).docs : [];
      const unique = new Map([...teaching.docs, ...studying].map((s) => [s.id, s]));
      const views = await Promise.all([...unique.values()].map((s) => courseView(s.id, s.data())));
      return views.sort((a, b) => a.className.localeCompare(b.className) || a.code.localeCompare(b.code) || a.title.localeCompare(b.title));
    },

    async createCourse(user, { classId, code, title, description }) {
      const id = randomUUID();
      const data = await db.runTransaction(async (tx) => {
        const c = await teachingClass(tx, classId, user.uid);
        if (c.archivedAt) fail(409, 'CLASS_ARCHIVED');
        const course = {
          classId,
          className: c.name,
          code: code.toUpperCase(),
          title,
          description: description || '',
          ownerId: user.uid,
          lecturerIds: [user.uid],
          lecturerName: displayName(user),
        };
        tx.create(courseRef(id), { ...course, createdAt: FieldValue.serverTimestamp() });
        // Also marks the class as changed, so deleting it at the same moment can't win.
        tx.update(classRef(classId), { updatedAt: FieldValue.serverTimestamp() });
        return course;
      });
      return courseView(id, data);
    },

    /** Everything on a module page except grades, which the route reads for the viewer. */
    async getCourse(uid, courseId) {
      const snap = await courseRef(courseId).get();
      if (!snap.exists || !(await canSeeCourse(direct, snap.data(), uid))) fail(404, 'COURSE_NOT_FOUND');
      const course = snap.data();
      const [view, announcements, assignments, students, workspaces] = await Promise.all([
        courseView(courseId, course),
        courseRef(courseId).collection('announcements').orderBy('createdAt', 'desc').get(),
        col('assignments').where('courseId', '==', courseId).orderBy('deadline').get(),
        classRef(course.classId).collection('members').where('role', '==', 'student').get(),
        col('groups').where('courseId', '==', courseId).get(),
      ]);
      const order = new Map(assignments.docs.map((d, i) => [d.id, i]));
      const teaches = course.lecturerIds.includes(uid);
      // Students see the groups to pick from, but of individual work only their own workspace.
      const groups = workspaces.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((g) => teaches || !g.individual || g.memberIds.includes(uid));
      return {
        ...view,
        // PEER-41: the page shows lecturer controls only to the module's own lecturers.
        teaches,
        isOwner: course.ownerId === uid,
        canArchive: !course.archivedAt && await courseComplete(direct, courseId),
        announcements: announcements.docs.map((d) => ({
          id: d.id,
          body: d.get('body'),
          authorName: d.get('authorName'),
          createdAt: iso(d.get('createdAt')),
          editedAt: d.get('editedAt') ? iso(d.get('editedAt')) : null,
        })),
        assignments: assignments.docs.map((d) => assignmentView(d.id, d.data(), teaches)),
        members: [
          ...course.lecturerIds.map((id) => ({ uid: id, name: course.lecturerName, role: 'lecturer' })),
          ...students.docs.map((d) => ({ uid: d.id, name: d.get('name'), role: 'student' })).sort(byName),
        ],
        groups: groups
          .sort((a, b) => order.get(a.assignmentId) - order.get(b.assignmentId) || byName(a, b))
          .map((g) => groupView(g.id, g)),
      };
    },

    async postAnnouncement(user, courseId, { body }) {
      if ((await teachingCourse(direct, courseId, user.uid)).archivedAt) fail(409, 'COURSE_ARCHIVED');
      const createdAt = Timestamp.fromMillis(now());
      const authorName = displayName(user);
      const ref = courseRef(courseId).collection('announcements').doc(randomUUID());
      await ref.set({ body, authorId: user.uid, authorName, createdAt });
      return { id: ref.id, body, authorName, createdAt: iso(createdAt) };
    },

    /**
     * PEER-37: any lecturer of the module changes its code, title or description. The code is
     * also kept on its assignments and groups, so they change in the same transaction.
     */
    async updateCourse(user, courseId, change) {
      const next = { ...change, ...(change.code !== undefined ? { code: change.code.toUpperCase() } : {}) };
      const course = await db.runTransaction(async (tx) => {
        const c = await teachingCourse(tx, courseId, user.uid);
        if (c.archivedAt) fail(409, 'COURSE_ARCHIVED');
        if (next.code !== undefined && next.code !== c.code) {
          const [assignments, groups] = await Promise.all([
            tx.get(col('assignments').where('courseId', '==', courseId)),
            tx.get(col('groups').where('courseId', '==', courseId)),
          ]);
          tooMany(assignments.size + groups.size);
          [...assignments.docs, ...groups.docs].forEach((d) => tx.update(d.ref, { courseCode: next.code }));
        }
        tx.update(courseRef(courseId), { ...next, updatedAt: FieldValue.serverTimestamp() });
        return { ...c, ...next };
      });
      return courseView(courseId, course);
    },

    /** Only the lecturer who made it, and only while it has no assignments (their work stays). */
    async deleteCourse(user, courseId) {
      await db.runTransaction(async (tx) => {
        const c = await teachingCourse(tx, courseId, user.uid);
        if (c.ownerId !== user.uid) fail(403, 'FORBIDDEN');
        const assignments = await tx.get(col('assignments').where('courseId', '==', courseId).limit(1));
        if (!assignments.empty) fail(409, 'COURSE_NOT_EMPTY');
        tx.delete(courseRef(courseId));
        audit(tx, user, 'Module deleted', { target: `${c.className} · ${c.code} ${c.title}`, details: { courseId, classId: c.classId } });
      });
      // Its announcements; deleting a document leaves its subcollections behind.
      await db.recursiveDelete(courseRef(courseId).collection('announcements'));
    },

    /** Archive a completed module without deleting its assignments, work, reports or grades. */
    async archiveCourse(user, courseId) {
      await db.runTransaction(async (tx) => {
        const c = await teachingCourse(tx, courseId, user.uid);
        if (c.ownerId !== user.uid) fail(403, 'FORBIDDEN');
        if (c.archivedAt) fail(409, 'COURSE_ARCHIVED');
        if (!(await courseComplete(tx, courseId))) fail(409, 'ASSIGNMENTS_NOT_COMPLETE');
        tx.update(courseRef(courseId), { archivedAt: FieldValue.serverTimestamp(), archivedBy: user.uid });
        audit(tx, user, 'Module archived', { target: `${c.className} · ${c.code} ${c.title}`, details: { courseId, classId: c.classId } });
      });
    },

    async restoreCourse(user, courseId) {
      await db.runTransaction(async (tx) => {
        const c = await teachingCourse(tx, courseId, user.uid);
        if (c.ownerId !== user.uid) fail(403, 'FORBIDDEN');
        if (!c.archivedAt) fail(409, 'COURSE_NOT_ARCHIVED');
        const klass = await tx.get(classRef(c.classId));
        if (klass.get('archivedAt')) fail(409, 'CLASS_ARCHIVED');
        tx.update(courseRef(courseId), { archivedAt: FieldValue.delete(), archivedBy: FieldValue.delete() });
        audit(tx, user, 'Module restored', { target: `${c.className} · ${c.code} ${c.title}`, details: { courseId, classId: c.classId } });
      });
    },

    async editAnnouncement(user, courseId, announcementId, { body }) {
      if ((await teachingCourse(direct, courseId, user.uid)).archivedAt) fail(409, 'COURSE_ARCHIVED');
      const ref = courseRef(courseId).collection('announcements').doc(announcementId);
      const snap = await ref.get();
      if (!snap.exists) fail(404, 'ANNOUNCEMENT_NOT_FOUND');
      const editedAt = Timestamp.fromMillis(now());
      await ref.update({ body, editedAt, editedBy: user.uid });
      return { id: ref.id, body, authorName: snap.get('authorName'), createdAt: iso(snap.get('createdAt')), editedAt: iso(editedAt) };
    },

    async deleteAnnouncement(user, courseId, announcementId) {
      if ((await teachingCourse(direct, courseId, user.uid)).archivedAt) fail(409, 'COURSE_ARCHIVED');
      const ref = courseRef(courseId).collection('announcements').doc(announcementId);
      if (!(await ref.get()).exists) fail(404, 'ANNOUNCEMENT_NOT_FOUND');
      await ref.delete();
    },

    /**
     * The assignment, its empty groups and its one student code, all or nothing. Individual work
     * has no groups: each student's own workspace is made when they start (joinGroup).
     */
    async createAssignment(user, courseId, { title, brief, deadline, rubric, individual = false, groupCount, groupSize, wordGoal = null, anonymousMarking = true }) {
      if (!(await covered(user))) fail(403, 'PLAN_NEEDED');
      const weights = Object.fromEntries(['time', 'edits', 'writing', 'tasks'].map((k) => [k, Math.round(rubric[k] * 100) / 100]));
      const id = randomUUID();
      const a = {
        title,
        brief,
        deadline: new Date(deadline).toISOString(),
        rubric: weights,
        wordGoal,
        anonymousMarking: anonymousMarking !== false,
        individual,
        groupCount: individual ? 0 : groupCount,
        groupSize: individual ? 1 : groupSize,
        joinCode: newCode(),
        joinOpen: true,
        courseId,
        collegeId: user.collegeId ?? null,
      };
      await db.runTransaction(async (tx) => {
        const course = await teachingCourse(tx, courseId, user.uid);
        if (course.archivedAt) fail(409, 'COURSE_ARCHIVED');
        tx.create(assignmentRef(id), {
          ...a,
          deadline: Timestamp.fromDate(new Date(deadline)),
          courseCode: course.code,
          classId: course.classId,
          createdBy: user.uid,
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.create(col('joinCodes').doc(a.joinCode), { assignmentId: id, role: 'student' });
        for (let number = 1; number <= a.groupCount; number += 1) {
          createGroupWorkspace(tx, db, { id: `group-${randomUUID()}`, name: `Group ${number}`, number, course, assignment: { id, ...a } });
        }
      });
      return assignmentView(id, a, true);
    },

    /**
     * Close or open joining, replace a code that got out, or (PEER-37) fix the title, brief or word goal.
     * The title, word goal and anonymous marking (PEER-65) are also kept on every workspace of the assignment. Deadlines change through
     * extensions (jobs/deadlines/extensions.js), one group at a time.
     */
    async updateAssignment(uid, assignmentId, { joinOpen, terminate, newCode: replace, title, brief, wordGoal, anonymousMarking }) {
      return db.runTransaction(async (tx) => {
        const { a } = await teachingAssignment(tx, assignmentId, uid);
        if (terminate) {
          if (a.terminatedAt) return assignmentView(assignmentId, a, true);
          const groups = await tx.get(col('groups').where('assignmentId', '==', assignmentId));
          tooMany(groups.size);
          const endedAt = Timestamp.fromMillis(now());
          const deadline = iso(endedAt);
          groups.docs.filter((g) => g.get('locked') !== true).forEach((g) => {
            tx.update(g.ref, { deadline, deadlineAt: endedAt });
          });
          const change = { terminatedAt: endedAt, deadline: endedAt, joinOpen: false };
          tx.update(assignmentRef(assignmentId), change);
          audit(tx, { uid, collegeId: a.collegeId }, 'Assignment ended', {
            target: a.title, details: { assignmentId, courseId: a.courseId, collegeId: a.collegeId ?? null },
          });
          return assignmentView(assignmentId, { ...a, ...change }, true);
        }
        if (a.terminatedAt && joinOpen === true) fail(409, 'DEADLINE_PASSED');
        const change = {};
        if (title !== undefined && title !== a.title) change.title = title;
        if (wordGoal !== undefined) change.wordGoal = wordGoal;
        if (anonymousMarking !== undefined) change.anonymousMarking = anonymousMarking;
        if (Object.keys(change).length) {
          const groups = await tx.get(col('groups').where('assignmentId', '==', assignmentId));
          tooMany(groups.size);
          const copied = {
            ...(change.title ? { assignmentTitle: title } : {}),
            ...(wordGoal !== undefined ? { wordGoal } : {}),
            ...(anonymousMarking !== undefined ? { anonymousMarking } : {}),
          };
          groups.docs.forEach((d) => tx.update(d.ref, copied));
        }
        if (brief !== undefined) change.brief = brief;
        if (joinOpen !== undefined) change.joinOpen = joinOpen;
        if (replace) {
          change.joinCode = newCode();
          tx.delete(col('joinCodes').doc(a.joinCode));
          tx.create(col('joinCodes').doc(change.joinCode), { assignmentId, role: 'student' });
        }
        tx.update(assignmentRef(assignmentId), change);
        return assignmentView(assignmentId, { ...a, ...change }, true);
      });
    },

    async addGroup(user, assignmentId) {
      if (!(await covered(user))) fail(403, 'PLAN_NEEDED');
      const id = `group-${randomUUID()}`;
      await db.runTransaction(async (tx) => {
        const { a, course } = await teachingAssignment(tx, assignmentId, user.uid);
        if (a.individual) fail(409, 'INDIVIDUAL_ASSIGNMENT');
        if (toMillis(a.deadline) <= now()) fail(409, 'DEADLINE_PASSED');
        if (a.groupCount >= MAX_GROUPS) fail(409, 'TOO_MANY_GROUPS');
        // The lowest free number, so a removed "Group 2" is made again rather than a second "Group 3".
        const groups = await tx.get(col('groups').where('assignmentId', '==', assignmentId));
        const used = new Set(groups.docs.map((d) => d.get('groupNumber')));
        let number = 1;
        while (used.has(number)) number += 1;
        tx.update(assignmentRef(assignmentId), { groupCount: a.groupCount + 1 });
        createGroupWorkspace(tx, db, { id, name: `Group ${number}`, number, course, assignment: { ...a, id: assignmentId, deadline: iso(a.deadline) } });
      });
      return groupView(id, (await col('groups').doc(id).get()).data());
    },

    /**
     * PEER-37: an assignment set by mistake. Only while no student has started it, so no
     * student's writing is ever deleted (a lecturer can move students out of groups first).
     */
    async deleteAssignment(user, assignmentId) {
      const refs = await db.runTransaction(async (tx) => {
        const { a, course } = await teachingAssignment(tx, assignmentId, user.uid);
        const [groups, places] = await Promise.all([
          tx.get(col('groups').where('assignmentId', '==', assignmentId)),
          tx.get(assignmentRef(assignmentId).collection('members').limit(1)),
        ]);
        if (groups.docs.some((d) => (d.get('submittedToLecturers') || []).length > 0)) fail(409, 'WORK_HANDED_IN');
        if (!places.empty || groups.docs.some((d) => (d.get('memberIds') || []).length > 0)) fail(409, 'STUDENTS_STARTED');
        tooMany(groups.size);
        groups.docs.forEach((d) => tx.delete(d.ref));
        tx.delete(col('joinCodes').doc(a.joinCode));
        tx.delete(assignmentRef(assignmentId));
        audit(tx, user, 'Assignment deleted', {
          target: `${course.code} · ${a.title}`,
          details: { assignmentId, courseId: a.courseId, collegeId: a.collegeId ?? null, groups: groups.size },
        });
        return groups.docs.map((d) => d.ref);
      });
      // Anything left under the empty workspaces.
      await Promise.all(refs.map((ref) => db.recursiveDelete(ref)));
    },

    /** PEER-37: one empty group of group work, never the last one. */
    async deleteGroup(user, assignmentId, groupId) {
      await db.runTransaction(async (tx) => {
        const { a, course } = await teachingAssignment(tx, assignmentId, user.uid);
        if (a.individual) fail(409, 'INDIVIDUAL_ASSIGNMENT');
        const group = await groupFor(tx, assignmentId, groupId);
        if (group.data.memberIds.length > 0 || group.data.submittedToLecturers.length > 0) fail(409, 'GROUP_NOT_EMPTY');
        if (a.groupCount <= 1) fail(409, 'LAST_GROUP');
        tx.update(assignmentRef(assignmentId), { groupCount: a.groupCount - 1 });
        tx.delete(group.ref);
        audit(tx, user, 'Group removed', {
          target: `${course.code} · ${a.title} · ${group.data.name}`,
          details: { assignmentId, groupId, collegeId: a.collegeId ?? null },
        });
      });
      await db.recursiveDelete(col('groups').doc(groupId));
      return { id: groupId };
    },

    /**
     * A student takes a place in a group. They need the assignment's code, or to be in its class.
     * The place is assignments/{id}/members/{uid}, so nobody is in two groups of one assignment.
     * In individual work there is no group to choose: the student's own workspace is made here.
     */
    async joinGroup(user, assignmentId, { groupId, code }) {
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(assignmentRef(assignmentId));
        if (!snap.exists) fail(404, 'ASSIGNMENT_NOT_FOUND');
        const a = snap.data();
        if (code) {
          if (code !== a.joinCode) fail(404, 'JOIN_CODE_INVALID');
        } else {
          const mine = await tx.get(classOfStudent(user.uid));
          if (!mine.exists || mine.get('classId') !== a.classId) fail(404, 'ASSIGNMENT_NOT_FOUND');
        }
        const placeRef = snap.ref.collection('members').doc(user.uid);
        const place = await tx.get(placeRef);
        if (a.individual) return startOwnWork(tx, user, assignmentId, a, place, placeRef);
        if (!groupId) fail(404, 'GROUP_NOT_FOUND');
        const to = await groupFor(tx, assignmentId, groupId);
        if (place.exists) {
          if (place.get('groupId') !== groupId) fail(409, 'ALREADY_IN_GROUP');
          return groupView(groupId, to.data); // joining twice is harmless
        }
        const course = await tx.get(courseRef(a.courseId));
        const klass = await tx.get(classRef(a.classId));
        if (!course.exists || course.get('archivedAt') || klass.get('archivedAt')) fail(409, 'COURSE_ARCHIVED');
        if (!a.joinOpen) fail(409, 'GROUPS_CLOSED');
        if (isLocked(to.data)) fail(409, 'DEADLINE_PASSED');
        if (to.data.memberIds.length >= a.groupSize) fail(409, 'GROUP_FULL');
        // The plan covers so many students; one who is in another assignment already counts.
        const takePlace = a.collegeId ? await takeStudentSeats(tx, db, { collegeId: a.collegeId, uids: [user.uid], now: now() }) : () => {};
        if (!takePlace) fail(409, 'STUDENT_LIMIT');
        const student = { uid: user.uid, name: displayName(user) };
        await moveMember(tx, db, { student, from: null, to });
        takePlace();
        tx.create(placeRef, { groupId });
        return groupView(groupId, {
          ...to.data,
          memberIds: [...to.data.memberIds, student.uid],
          memberNames: { ...to.data.memberNames, [student.uid]: student.name },
        });
      });
    },

    /** The lecturer moves a student to another group, or out of their group (groupId null). */
    async moveStudent(lecturer, assignmentId, uid, groupId) {
      await db.runTransaction(async (tx) => {
        const { a } = await teachingAssignment(tx, assignmentId, lecturer.uid);
        if (a.individual) fail(409, 'INDIVIDUAL_ASSIGNMENT');
        const placeRef = assignmentRef(assignmentId).collection('members').doc(uid);
        const place = await tx.get(placeRef);
        if (!place.exists) fail(404, 'MEMBER_NOT_FOUND');
        if (place.get('groupId') === groupId) return;
        const from = await groupFor(tx, assignmentId, place.get('groupId'));
        const to = groupId ? await groupFor(tx, assignmentId, groupId) : null;
        if (isLocked(from.data) || (to && isLocked(to.data))) fail(409, 'DEADLINE_PASSED');
        if (to && to.data.memberIds.length >= a.groupSize) fail(409, 'GROUP_FULL');
        await moveMember(tx, db, { student: { uid, name: from.data.memberNames[uid] || 'User' }, from, to, movedBy: lecturer });
        if (to) tx.set(placeRef, { groupId });
        else tx.delete(placeRef);
      });
      return { uid, groupId };
    },
  };
}
