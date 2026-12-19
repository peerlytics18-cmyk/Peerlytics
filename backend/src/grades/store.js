// PEER-59: releasing grades together, and a lecturer's overview of an assignment.
//
// Grades a lecturer saves (groups/{g}/grades/{uid}, firestore.rules) stay hidden from students
// until the lecturer releases them: hand-in sets groups/{g}.gradesReleased = false, and only
// this store sets it to true (it is a server-only field). Groups handed in before PEER-59 have
// no field and stay visible, as they always were.
//
// The overview shows counts only (writing time, edits, tasks, hand-in, grades saved), never text,
// so a lecturer can see who has started before the work is handed in.
import { inbox, notice } from '../notifications/notice.js';
import { isAnonymous, namerFor } from '../../../src/utils/anonymous.js';

export class GradesError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code) => {
  throw new GradesError(status, code);
};

const handedTo = (g, uid) => (g.lecturerIds || []).includes(uid) && (g.submittedToLecturers || []).includes(uid);

export function createGradesStore(db, { now = Date.now } = {}) {
  const groups = db.collection('groups');

  /** The assignment and its module, when `uid` teaches it. */
  async function teaching(assignmentId, uid) {
    const a = await db.collection('assignments').doc(assignmentId).get();
    const course = a.exists ? await db.collection('courses').doc(a.get('courseId')).get() : null;
    if (!course?.exists || !(course.get('lecturerIds') || []).includes(uid)) fail(404, 'ASSIGNMENT_NOT_FOUND');
    return { assignment: { id: a.id, ...a.data() }, course: course.data() };
  }

  /**
   * Release and tell each student once per group. Returns how many were released. Firestore takes
   * at most 500 writes per batch, so a large assignment goes in several, a group never split.
   */
  async function release(docs, actor) {
    const todo = docs.filter((d) => d.get('gradesReleased') !== true);
    if (!todo.length) return 0;
    let batch = db.batch();
    let writes = 0;
    const at = new Date(now());
    for (const d of todo) {
      const size = 1 + (d.get('memberIds') || []).length;
      if (writes > 0 && writes + size > 450) {
        await batch.commit();
        batch = db.batch();
        writes = 0;
      }
      writes += size;
      batch.update(d.ref, { gradesReleased: true, gradesReleasedAt: at, gradesReleasedBy: actor.uid });
      for (const uid of d.get('memberIds') || []) {
        batch.set(inbox(db, uid).doc(`grades_${d.id}`), notice({
          type: 'info',
          message: `released the grades for "${d.get('assignmentTitle') || d.get('name') || 'your work'}".`,
          actor,
          link: { view: 'workspace', groupId: d.id },
        }));
      }
    }
    await batch.commit();
    return todo.length;
  }

  return {
    /** One workspace handed in to this lecturer. */
    async releaseGroup(actor, groupId) {
      const snap = await groups.doc(groupId).get();
      if (!snap.exists || !handedTo(snap.data(), actor.uid)) fail(404, 'GROUP_NOT_FOUND');
      return { released: await release([snap], actor) };
    },

    /** Every group of an assignment that was handed in to this lecturer; the rest wait. */
    async releaseAssignment(actor, assignmentId) {
      await teaching(assignmentId, actor.uid);
      const snap = await groups.where('assignmentId', '==', assignmentId).get();
      const ready = snap.docs.filter((d) => handedTo(d.data(), actor.uid));
      const released = await release(ready, actor);
      return { released, notHandedIn: snap.docs.filter((d) => (d.get('memberIds') || []).length && !handedTo(d.data(), actor.uid)).length };
    },

    /**
     * Counts for each group of an assignment: per student whether they have started, their edits,
     * writing minutes and tasks; per group whether it was handed in, grades saved and released.
     */
    async overview(actor, assignmentId) {
      const { assignment } = await teaching(assignmentId, actor.uid);
      const snap = await groups.where('assignmentId', '==', assignmentId).get();
      const rows = await Promise.all(
        snap.docs
          .filter((d) => (d.get('memberIds') || []).length > 0)
          .map(async (d) => {
            const g = d.data();
            const [metrics, tasks, grades] = await Promise.all([
              db.collection('analytics').doc(d.id).collection('members').get(),
              d.ref.collection('tasks').get(),
              d.ref.collection('grades').get(),
            ]);
            const byUid = new Map(metrics.docs.map((m) => [m.id, m.data()]));
            const nameOf = namerFor({ ...g, id: d.id }); // PEER-65: labels while marked anonymously
            const students = (g.memberIds || []).map((uid) => {
              const m = byUid.get(uid) || {};
              const mine = tasks.docs.filter((t) => t.get('assigneeId') === uid);
              const edits = Math.max(0, Math.round(Number(m.edits) || 0));
              const minutes = Math.max(0, Math.round(Number(m.timeSpent) || 0));
              return {
                uid,
                name: nameOf(uid, g.memberNames?.[uid] || 'Student'),
                started: edits > 0 || minutes > 0,
                edits,
                minutes,
                tasksAssigned: mine.length,
                tasksDone: mine.filter((t) => t.get('done') === true).length,
                graded: grades.docs.some((x) => x.id === uid && typeof x.get('grade') === 'number'),
              };
            });
            students.sort((a, b) => a.name.localeCompare(b.name));
            return {
              id: d.id,
              name: g.individual ? students[0]?.name || g.name : g.name,
              anonymous: isAnonymous(g),
              individual: g.individual === true,
              handedIn: (g.submittedToLecturers || []).length > 0,
              handedInToYou: handedTo(g, actor.uid),
              // Older hand-ins have no field and were always visible.
              released: (g.submittedToLecturers || []).length > 0 && g.gradesReleased !== false,
              students,
            };
          })
      );
      rows.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
      return { assignment: { id: assignment.id, title: assignment.title, deadline: assignment.deadline || null, individual: assignment.individual === true }, groups: rows };
    },
  };
}

/** Hand-in hides the grades until the lecturer releases them, unless they already were. */
export const hideGradesOnHandIn = (group) => (group?.gradesReleased === true ? {} : { gradesReleased: false });

