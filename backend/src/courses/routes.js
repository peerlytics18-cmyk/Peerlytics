// Classes (1IT, 4EE) and modules: /api/classes, /api/courses, /api/assignments. Students and
// lecturers only. The data is in Firestore: classes and modules in store.js, group
// workspaces and grades in workspaces.js. Join codes are guessable in theory, so joining is rate limited.
import express from 'express';
import { sendError, zodDetails } from '../auth/errors.js';
import { getAdmin } from '../auth/firebaseAdmin.js';
import { limitPerUser } from '../auth/limitPerUser.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import { emptyBody } from '../auth/roles.js';
import {
  announcementBody, assignmentBody, assignmentPatch, classBody, classPatch, courseBody, coursePatch, groupId, joinBody, joinGroupBody, moveBody,
  uidParam, uuidParam,
} from './schemas.js';
import { CourseError, createCourseStore } from './store.js';
import { mirrorClass, readGrades } from './workspaces.js';

export const JOIN_LIMIT = { max: 10, windowMs: 60_000 };

const wrap = (fn) => (req, res, next) =>
  fn(req, res, next).catch((err) => (err instanceof CourseError ? sendError(res, err.status, err.code, err.details) : next(err)));

function parse(schema, value) {
  const out = schema.safeParse(value);
  if (!out.success) throw Object.assign(new CourseError(400, 'INVALID_BODY'), { details: zodDetails(out.error) });
  return out.data;
}

const idOf = (req, name = 'id') => {
  const out = uuidParam.safeParse(req.params[name]);
  if (!out.success) throw new CourseError(404, 'NOT_FOUND');
  return out.data;
};

/** @param {{ getClients?: typeof getAdmin, store?: ReturnType<typeof createCourseStore>, now?: () => number }} deps */
export function createCourseRouter({ getClients = getAdmin, store, now = Date.now } = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth(() => getClients()?.auth ?? null);
  const firestore = () => getClients()?.db ?? null;

  // Firebase may be set up after this router is built, so the store is made on first use.
  let courses = store ?? null;
  function ready(_req, res, next) {
    if (!courses && firestore()) courses = createCourseStore(firestore(), { now });
    return courses ? next() : sendError(res, 503, 'DATABASE_UNAVAILABLE');
  }
  const anyone = [requireAuth, requireRole('student', 'lecturer'), ready];
  const lecturer = [requireAuth, requireRole('lecturer'), ready];
  const student = [requireAuth, requireRole('student'), ready];

  // The name people see comes from the profile, not from the request.
  async function person(req) {
    const profile = await firestore().collection('users').doc(req.user.uid).get();
    const { uid, email, role, collegeId } = req.user;
    return { uid, email, role, collegeId, name: (profile.exists && profile.get('name')) || email?.split('@')[0] || 'User' };
  }

  const limitJoins = limitPerUser({ ...JOIN_LIMIT, now });

  async function mirror(uid, name) {
    try {
      await mirrorClass(firestore(), uid, name);
    } catch (err) {
      console.warn('[classes] profile class not updated:', err.message);
    }
  }

  // ── Classes ──
  router.get('/classes', anyone, wrap(async (req, res) => {
    res.json({ classes: await courses.listClasses(req.user.uid) });
  }));

  router.post('/classes', lecturer, wrap(async (req, res) => {
    const { name } = parse(classBody, req.body);
    const user = await person(req);
    res.status(201).json(await courses.createClass(user, { name, collegeRef: user.collegeId }));
  }));

  // One box for every code: a class code joins the class, an assignment code shows its groups.
  router.post('/join', anyone, limitJoins, wrap(async (req, res) => {
    const { code } = parse(joinBody, req.body);
    const joined = await courses.useCode(await person(req), code);
    if (req.user.role === 'student' && joined.kind === 'class') await mirror(req.user.uid, joined.name);
    res.json(joined);
  }));

  router.patch('/classes/:id', lecturer, wrap(async (req, res) => {
    res.json(await courses.updateClass(req.user.uid, idOf(req), parse(classPatch, req.body)));
  }));

  router.delete('/classes/:id', lecturer, wrap(async (req, res) => {
    await courses.deleteClass(req.user.uid, idOf(req));
    res.json({ ok: true });
  }));

  router.post('/classes/:id/archive', lecturer, wrap(async (req, res) => {
    await courses.archiveClass(await person(req), idOf(req));
    res.json({ ok: true });
  }));
  router.post('/classes/:id/restore', lecturer, wrap(async (req, res) => {
    await courses.restoreClass(await person(req), idOf(req));
    res.json({ ok: true });
  }));

  router.get('/classes/:id/members', lecturer, wrap(async (req, res) => {
    res.json({ members: await courses.listClassMembers(req.user.uid, idOf(req)) });
  }));

  router.delete('/classes/:id/members/:uid', lecturer, wrap(async (req, res) => {
    const memberId = parse(uidParam, req.params.uid);
    const { role } = await courses.removeClassMember(req.user.uid, idOf(req), memberId);
    if (role === 'student') await mirror(memberId, '');
    res.json({ ok: true });
  }));

  // PEER-43: a student leaves their own class.
  router.post('/classes/:id/leave', student, wrap(async (req, res) => {
    parse(emptyBody, req.body ?? {});
    await courses.leaveClass(req.user.uid, idOf(req));
    await mirror(req.user.uid, '');
    res.json({ ok: true });
  }));

  // ── Modules ──
  router.get('/courses', anyone, wrap(async (req, res) => {
    res.json({ courses: await courses.listCourses(req.user.uid) });
  }));

  router.post('/courses', lecturer, wrap(async (req, res) => {
    const body = parse(courseBody, req.body);
    res.status(201).json(await courses.createCourse(await person(req), body));
  }));

  router.get('/courses/:id', anyone, wrap(async (req, res) => {
    const course = await courses.getCourse(req.user.uid, idOf(req));
    res.json({ ...course, grades: await readGrades(firestore(), course.groups, req.user) });
  }));

  router.patch('/courses/:id', lecturer, wrap(async (req, res) => {
    const courseId = idOf(req);
    res.json(await courses.updateCourse(await person(req), courseId, parse(coursePatch, req.body)));
  }));

  router.delete('/courses/:id', lecturer, wrap(async (req, res) => {
    await courses.deleteCourse(await person(req), idOf(req));
    res.json({ ok: true });
  }));

  router.post('/courses/:id/archive', lecturer, wrap(async (req, res) => {
    await courses.archiveCourse(await person(req), idOf(req));
    res.json({ ok: true });
  }));
  router.post('/courses/:id/restore', lecturer, wrap(async (req, res) => {
    await courses.restoreCourse(await person(req), idOf(req));
    res.json({ ok: true });
  }));

  router.patch('/courses/:id/announcements/:aid', lecturer, wrap(async (req, res) => {
    const [courseId, announcementId] = [idOf(req), idOf(req, 'aid')];
    res.json(await courses.editAnnouncement(await person(req), courseId, announcementId, parse(announcementBody, req.body)));
  }));

  router.delete('/courses/:id/announcements/:aid', lecturer, wrap(async (req, res) => {
    await courses.deleteAnnouncement(await person(req), idOf(req), idOf(req, 'aid'));
    res.json({ ok: true });
  }));

  router.post('/courses/:id/announcements', lecturer, wrap(async (req, res) => {
    const body = parse(announcementBody, req.body);
    res.status(201).json(await courses.postAnnouncement(await person(req), idOf(req), body));
  }));

  router.post('/courses/:id/assignments', lecturer, wrap(async (req, res) => {
    const body = parse(assignmentBody, req.body);
    if (Date.parse(body.deadline) <= now()) throw new CourseError(400, 'DEADLINE_IN_PAST');
    res.status(201).json(await courses.createAssignment(await person(req), idOf(req), body));
  }));

  // ── Groups: one live workspace per group, made with the assignment ──
  router.patch('/assignments/:id', lecturer, wrap(async (req, res) => {
    res.json(await courses.updateAssignment(req.user.uid, idOf(req), parse(assignmentPatch, req.body)));
  }));

  router.delete('/assignments/:id', lecturer, wrap(async (req, res) => {
    await courses.deleteAssignment(await person(req), idOf(req));
    res.json({ ok: true });
  }));

  router.delete('/assignments/:id/groups/:gid', lecturer, wrap(async (req, res) => {
    const assignmentId = idOf(req);
    const out = groupId.safeParse(req.params.gid);
    if (!out.success) throw new CourseError(404, 'NOT_FOUND');
    res.json(await courses.deleteGroup(await person(req), assignmentId, out.data));
  }));

  router.post('/assignments/:id/groups', lecturer, wrap(async (req, res) => {
    res.status(201).json(await courses.addGroup(await person(req), idOf(req)));
  }));

  router.post('/assignments/:id/join', student, limitJoins, wrap(async (req, res) => {
    const assignmentId = idOf(req);
    const body = parse(joinGroupBody, req.body);
    res.json(await courses.joinGroup(await person(req), assignmentId, body));
  }));

  router.put('/assignments/:id/students/:uid', lecturer, wrap(async (req, res) => {
    const assignmentId = idOf(req);
    const uid = parse(uidParam, req.params.uid);
    const { groupId } = parse(moveBody, req.body);
    res.json(await courses.moveStudent(await person(req), assignmentId, uid, groupId));
  }));

  return router;
}
