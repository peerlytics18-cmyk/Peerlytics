// What the Modules tab needs from the backend (backend/src/courses/routes.js). src/api/index.js
// passes these methods as `courseApi`; each returns a promise and throws ApiError on failure.
//
//   listClasses()  createClass({ name })  useCode(code)  updateClass(id, { joinEnabled | newCodes })
//   deleteClass(id)  listClassMembers(id)  removeClassMember(id, uid)  leaveClass(id) (a student, PEER-43)
//   getMyAiWords() -> AiWords (PEER-74, lecturers)
//   listMyCourses()  createCourse({ classId, code, title, description })  getCourse(id)
//   postAnnouncement(courseId, { body })  editAnnouncement(courseId, id, { body })  deleteAnnouncement(courseId, id)
//   updateCourse(id, { code?, title?, description? })  deleteCourse(id)   (only without assignments)
//   createAssignment(courseId, { title, brief, deadline, rubric, groupCount, groupSize } | { ..., individual: true })
//       deadline: ISO string; rubric: { time, edits, writing, tasks } fractions summing to 1
//   updateAssignment(id, { joinOpen | newCode | title | brief })  addGroup(assignmentId)
//   deleteAssignment(id)  (only before any student starts)  deleteGroup(assignmentId, groupId)  (only an empty group, never the last)
//   releaseAssignmentGrades(id) -> { released, notHandedIn }  assignmentOverview(id) -> Overview (PEER-59, lecturers)
//   joinGroup(assignmentId, { groupId?, code? })  (no groupId: start your own workspace in individual work)  moveStudent(assignmentId, uid, groupId | null)
//
// Shapes:
//   Class         { id, name, lecturerNames[], studentCount } + for its lecturers { joinCode, lecturerCode, joinEnabled, isOwner }
//   Course        { id, code, title, description, classId, className, lecturerName, nextAssignment: { title, deadline } | null }
//   CourseDetail  Course + { announcements[], assignments[], groups[], members[], grades[] }
//   Announcement  { id, body, authorName, createdAt, editedAt | null }
//   Assignment    { id, title, brief, deadline, rubric, individual, groupCount, groupSize, joinOpen } + for its lecturers { joinCode }
//   Group         { id, name, assignmentId, assignmentTitle, status, members: { uid, name }[] }   id = the workspace id; status open | locked | submitted
//   Member        { uid, name, role }
//   Grade         { id, studentName, assignmentTitle, grade }   grade 0-10, or null if not graded
//                 students also get released: false while the lecturer hasn't released the grade (PEER-59)
//   AiWords       { subscription: { startsAt, endsAt, pool: { total, used, left, share } } | null, words, checks,
//                   byCourse: [{ courseId, words, checks }] }
//   Overview      { assignment: { id, title, deadline, individual }, groups: [{ id, name, individual, handedIn,
//                   handedInToYou, released, students: [{ uid, name, started, edits, minutes, tasksAssigned, tasksDone, graded }] }] }

export const COURSE_API_METHODS = Object.freeze([
  'listClasses',
  'getMyAiWords',
  'createClass',
  'useCode',
  'updateClass',
  'deleteClass',
  'archiveClass',
  'restoreClass',
  'listClassMembers',
  'removeClassMember',
  'leaveClass',
  'listMyCourses',
  'createCourse',
  'getCourse',
  'postAnnouncement',
  'updateCourse',
  'deleteCourse',
  'archiveCourse',
  'restoreCourse',
  'editAnnouncement',
  'deleteAnnouncement',
  'deleteAssignment',
  'deleteGroup',
  'createAssignment',
  'updateAssignment',
  'addGroup',
  'joinGroup',
  'moveStudent',
  'releaseAssignmentGrades',
  'assignmentOverview',
]);

/** True only when `api` provides every method the Modules tab calls. */
export function isCourseApiReady(api) {
  return api != null && COURSE_API_METHODS.every((name) => typeof api[name] === 'function');
}
