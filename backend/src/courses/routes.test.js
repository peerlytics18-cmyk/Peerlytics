// Class and module routes: who may call them, what they accept, and the Firestore side.
// The store is stubbed here; store.emulator.itest.js runs it on the Firestore emulator.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { fakeFirestore } from '../jobs/deadlines/fakeFirestore.js';
import { JOIN_LIMIT, createCourseRouter } from './routes.js';
import { assignmentBody, assignmentPatch, classBody, coursePatch, joinBody, newCode } from './schemas.js';
import { CourseError } from './store.js';
import { labelsFor } from '../../../src/utils/anonymous.js';

const ID = '11111111-1111-4111-8111-111111111111';
const TOKENS = Object.fromEntries(
  [['lec', 'lecturer'], ['stu', 'student'], ['boss', 'superAdmin'], ['new', undefined]].map(([uid, role]) => [uid, { uid, email: `${uid}@x.bt`, ...(role ? { role } : {}) }])
);
let calls;
let store;
let fs;
let server;
let base;
let clock;
const record = (name, result) => async (...args) => {
  calls.push([name, ...args]);
  return typeof result === 'function' ? result(...args) : result;
};

before(async () => {
  const app = express();
  app.use(express.json());
  const getClients = () => ({ auth: fakeAuth({ tokens: TOKENS }), db: fs });
  const proxy = new Proxy({}, { get: (_t, name) => store[name] });
  app.use('/api', createCourseRouter({ getClients, store: proxy, now: () => clock }));
  app.use('/none', createCourseRouter({ getClients: () => ({ ...getClients(), db: null }) }));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  calls = [];
  clock = (clock ?? 0) + JOIN_LIMIT.windowMs;
  fs = fakeFirestore({ 'users/stu': { name: 'Pema' }, 'users/lec': { name: 'Karma' } });
  store = {};
});

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), retryAfter: res.headers.get('Retry-After') };
}

test('every route needs a sign-in and a student or lecturer role', async () => {
  for (const [method, path] of [['GET', '/classes'], ['POST', '/join'], ['GET', '/courses'], ['GET', `/courses/${ID}`], ['POST', `/assignments/${ID}/join`]]) {
    assert.equal((await call(method, `/api${path}`)).status, 401, path);
    assert.equal((await call(method, `/api${path}`, 'boss')).status, 403, path);
    assert.equal((await call(method, `/api${path}`, 'new')).body.code, 'NO_ROLE', path);
  }
});

test('students cannot use the lecturer routes', async () => {
  for (const [method, path] of [
    ['POST', '/classes'], ['PATCH', `/classes/${ID}`], ['DELETE', `/classes/${ID}`], ['GET', `/classes/${ID}/members`],
    ['DELETE', `/classes/${ID}/members/x`], ['POST', '/courses'], ['POST', `/courses/${ID}/announcements`], ['POST', `/courses/${ID}/assignments`],
    ['PATCH', `/assignments/${ID}`], ['POST', `/assignments/${ID}/groups`], ['PUT', `/assignments/${ID}/students/stu2`],
    // PEER-37
    ['PATCH', `/courses/${ID}`], ['DELETE', `/courses/${ID}`], ['PATCH', `/courses/${ID}/announcements/${ID}`],
    ['DELETE', `/courses/${ID}/announcements/${ID}`], ['DELETE', `/assignments/${ID}`], ['DELETE', `/assignments/${ID}/groups/group-1`],
  ]) assert.equal((await call(method, `/api${path}`, 'stu', method === 'GET' ? undefined : {})).status, 403, path);
});

test('without a database the routes say so', async () => {
  assert.equal((await call('GET', '/none/classes', 'stu')).body.code, 'DATABASE_UNAVAILABLE');
});

test('joining cleans the code, uses the profile name and puts the class on the profile', async () => {
  store.useCode = record('useCode', { kind: 'class', id: ID, name: '1IT' });
  const r = await call('POST', '/api/join', 'stu', { code: ' abcd-2345 ' });
  assert.equal(r.status, 200);
  assert.equal(calls[0][1].name, 'Pema');
  assert.equal(calls[0][1].role, 'student');
  assert.equal(calls[0][2], 'ABCD2345');
  assert.equal(fs.store.get('users/stu').classSection, '1IT');
  await call('POST', '/api/join', 'lec', { code: 'ABCD2345' });
  assert.equal(fs.store.get('users/lec').classSection, undefined, 'a lecturer has no single class');
  store.useCode = async () => ({ kind: 'assignment', id: ID, title: 'Report', name: 'not a class' });
  await call('POST', '/api/join', 'stu', { code: 'ABCD2345' });
  assert.equal(fs.store.get('users/stu').classSection, '1IT', 'an assignment code changes no class');
});

test('a second class is refused with a clear message', async () => {
  store.useCode = async () => { throw new CourseError(409, 'ALREADY_IN_CLASS'); };
  const r = await call('POST', '/api/join', 'stu', { code: 'ABCD2345' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /one class only/);
});

test('guessing codes is rate limited per person', async () => {
  store.useCode = async () => { throw new CourseError(404, 'JOIN_CODE_INVALID'); };
  for (let i = 0; i < JOIN_LIMIT.max; i += 1) assert.equal((await call('POST', '/api/join', 'stu', { code: 'X' })).status, 404);
  const r = await call('POST', '/api/join', 'stu', { code: 'X' });
  assert.equal(r.status, 429);
  assert.equal(r.retryAfter, '60');
  assert.equal((await call('POST', '/api/join', 'lec', { code: 'X' })).status, 404);
});

test('removing a student clears the class on their profile', async () => {
  await fs.doc('users/stu').set({ classSection: '1IT' }, { merge: true });
  store.removeClassMember = record('removeClassMember', { role: 'student' });
  assert.equal((await call('DELETE', `/api/classes/${ID}/members/stu`, 'lec')).status, 200);
  assert.equal(fs.store.get('users/stu').classSection, '');
});

test('PEER-43: a student leaves their own class; lecturers use removal instead', async () => {
  await fs.doc('users/stu').set({ classSection: '1IT' }, { merge: true });
  store.leaveClass = record('leaveClass', { ok: true });
  assert.equal((await call('POST', `/api/classes/${ID}/leave`, 'stu', {})).status, 200);
  assert.equal(fs.store.get('users/stu').classSection, '');
  assert.equal((await call('POST', `/api/classes/${ID}/leave`, 'lec', {})).status, 403);
  assert.equal((await call('POST', `/api/classes/${ID}/leave`, 'stu', { extra: 1 })).status, 400);
});

test('bodies are checked; bad ids are 404', async () => {
  assert.equal((await call('POST', '/api/classes', 'lec', { name: '1IT!' })).body.details[0].path, 'name');
  assert.equal((await call('GET', '/api/courses/nope', 'stu')).status, 404);
  const good = { title: 'Report', brief: 'Do it', deadline: new Date(clock + 1000).toISOString(), groupCount: 10, groupSize: 5, rubric: { time: 0.3333, edits: 0.3333, writing: 0.3334, tasks: 0 } };
  assert.equal(assignmentBody.safeParse(good).success, false, 'rounds to 99%');
  good.rubric = { time: 0.1, edits: 0.2, writing: 0.5, tasks: 0.2 };
  assert.equal(assignmentBody.safeParse(good).success, true);
  for (const bad of [{ groupCount: 0 }, { groupCount: 61 }, { groupSize: 0 }, { groupSize: 11 }, { groupSize: 2.5 }]) {
    assert.equal(assignmentBody.safeParse({ ...good, ...bad }).success, false, JSON.stringify(bad));
  }
  // PEER-50: a word goal is optional and a real range.
  assert.equal(assignmentBody.safeParse({ ...good, wordGoal: { min: 1000, max: 1500 } }).success, true);
  for (const wordGoal of [{ min: 1000 }, { min: 1500, max: 1000 }, { min: 0, max: 5 }, { min: 1, max: 200_000 }, { min: 1.5, max: 9 }, { min: 1, max: 2, x: 3 }]) {
    assert.equal(assignmentBody.safeParse({ ...good, wordGoal }).success, false, JSON.stringify(wordGoal));
  }
  assert.equal(assignmentPatch.safeParse({ wordGoal: null }).success, true);
  // Groups need a number and a size; individual work needs neither.
  const { groupCount, groupSize, ...noGroups } = good;
  assert.deepEqual([groupCount, groupSize], [10, 5]);
  assert.equal(assignmentBody.safeParse(noGroups).success, false);
  assert.equal(assignmentBody.safeParse({ ...noGroups, individual: true }).success, true);
  assert.equal(assignmentBody.parse(good).individual, false);
  assert.equal((await call('POST', `/api/courses/${ID}/assignments`, 'lec', { ...good, deadline: new Date(clock).toISOString() })).body.code, 'DEADLINE_IN_PAST');
});

test('class names and codes are normalised', () => {
  assert.equal(classBody.parse({ name: ' 1 it ' }).name, '1IT');
  assert.equal(classBody.parse({ name: '4a' }).name, '4A');
  assert.equal(joinBody.parse({ code: 'ab cd-23 45' }).code, 'ABCD2345');
  for (let i = 0; i < 50; i += 1) assert.match(newCode(), /^[A-HJKMNP-Z2-9]{8}$/);
});

test('a student joins one group; the lecturer cannot take a place', async () => {
  store.joinGroup = record('joinGroup', { id: 'group-1' });
  assert.equal((await call('POST', `/api/assignments/${ID}/join`, 'lec', { groupId: 'group-1' })).status, 403);
  assert.equal((await call('POST', `/api/assignments/${ID}/join`, 'stu', { groupId: 'a/b' })).body.code, 'INVALID_BODY');
  assert.equal((await call('POST', `/api/assignments/${ID}/join`, 'stu', { groupId: 'group-1', code: 'abcd 2345' })).status, 200);
  assert.deepEqual([calls[0][1].name, calls[0][2], calls[0][3]], ['Pema', ID, { groupId: 'group-1', code: 'ABCD2345' }]);
  // Individual work: no group is named.
  assert.equal((await call('POST', `/api/assignments/${ID}/join`, 'stu', {})).status, 200);
  assert.deepEqual(calls[1][3], {});
});

test('the lecturer moves a student by uid, and takes them out with null', async () => {
  store.moveStudent = record('moveStudent', {});
  for (const groupId of ['group-2', null]) assert.equal((await call('PUT', `/api/assignments/${ID}/students/stu`, 'lec', { groupId })).status, 200);
  assert.deepEqual(calls.map((c) => c.slice(2)), [[ID, 'stu', 'group-2'], [ID, 'stu', null]]);
  assert.equal((await call('PUT', `/api/assignments/${ID}/students/stu`, 'lec', {})).body.code, 'INVALID_BODY');
});

test('a student sees only their own grade; the lecturer sees the group', async () => {
  fs.store.set('groups/g1', {});
  fs.store.set('groups/g1/grades/stu', { grade: 8 });
  fs.store.set('groups/g1/grades/stu2', { grade: 5 });
  store.getCourse = async () => ({ id: ID, groups: [{ id: 'g1', members: [{ uid: 'stu', name: 'Pema' }, { uid: 'stu2', name: 'Dorji' }], assignmentTitle: 'Report' }] });
  const own = (await call('GET', `/api/courses/${ID}`, 'stu')).body;
  assert.deepEqual(own.grades.map((g) => [g.studentName, g.grade]), [['Pema', 8]]);
  const all = (await call('GET', `/api/courses/${ID}`, 'lec')).body;
  assert.deepEqual(all.grades.map((g) => g.grade), [8, 5]);
});

test('PEER-57: the lecturer gets what the grade export needs; a student does not', async () => {
  const at = new Date('2026-12-01T10:00:00Z');
  fs.store.set('groups/g1', {});
  fs.store.set('groups/g1/grades/stu', { grade: 7, suggestedGrade: 6, isOverride: true, overrideReason: 'Good sources', lecturerName: 'Dr Tashi', updatedAt: at });
  fs.store.set('groups/g1/grades/stu2', { grade: 5, suggestedGrade: 5, isOverride: false, overrideReason: '', lecturerName: 'Dr Tashi' });
  store.getCourse = async () => ({ id: ID, groups: [{ id: 'g1', name: 'Group 1', status: 'submitted', members: [{ uid: 'stu', name: 'Pema' }, { uid: 'stu2', name: 'Dorji' }, { uid: 'stu3', name: 'Karma' }], assignmentTitle: 'Report' }] });
  const all = (await call('GET', `/api/courses/${ID}`, 'lec')).body.grades;
  assert.deepEqual(all[0], { id: 'g1:stu', studentName: 'Pema', assignmentTitle: 'Report', grade: 7, groupName: 'Group 1', submitted: true, suggestedGrade: 6, overridden: true, overrideReason: 'Good sources', gradedBy: 'Dr Tashi', gradedAt: at.toISOString() });
  assert.equal(all[1].overrideReason, '');
  assert.deepEqual([all[2].grade, all[2].suggestedGrade, all[2].gradedBy], [null, null, '']);
  const own = (await call('GET', `/api/courses/${ID}`, 'stu')).body.grades;
  assert.deepEqual(Object.keys(own[0]).sort(), ['assignmentTitle', 'grade', 'id', 'released', 'studentName']);
});

test('PEER-59: a student gets no grade until the lecturer releases it', async () => {
  fs.store.set('groups/g1', { gradesReleased: false });
  fs.store.set('groups/g1/grades/stu', { grade: 8 });
  store.getCourse = async () => ({ id: ID, groups: [{ id: 'g1', members: [{ uid: 'stu', name: 'Pema' }], assignmentTitle: 'Report' }] });
  const hidden = (await call('GET', `/api/courses/${ID}`, 'stu')).body.grades;
  assert.deepEqual(hidden.map((g) => [g.grade, g.released]), [[null, false]]);
  assert.equal((await call('GET', `/api/courses/${ID}`, 'lec')).body.grades[0].grade, 8);
  fs.store.set('groups/g1', { gradesReleased: true });
  const shown = (await call('GET', `/api/courses/${ID}`, 'stu')).body.grades;
  assert.deepEqual(shown.map((g) => [g.grade, g.released]), [[8, true]]);
});

test('PEER-65: marked anonymously, the lecturer gets labels until the grades are released', async () => {
  const members = [{ uid: 'stu', name: 'Pema' }, { uid: 'stu2', name: 'Dorji' }];
  fs.store.set('groups/g1', { memberIds: ['stu', 'stu2'], memberNames: { stu: 'Pema', stu2: 'Dorji' }, gradesReleased: false });
  fs.store.set('groups/g1/grades/stu', { grade: 8 });
  store.getCourse = async () => ({ id: ID, groups: [{ id: 'g1', name: 'Group 1', members, assignmentTitle: 'Report' }] });
  const labels = labelsFor({ id: 'g1', memberIds: ['stu', 'stu2'] });
  let all = (await call('GET', `/api/courses/${ID}`, 'lec')).body.grades;
  assert.deepEqual(all.map((g) => g.studentName), [labels.get('stu'), labels.get('stu2')]);
  assert.equal(JSON.stringify(all).includes('Pema'), false);
  // The student still sees their own name.
  assert.equal((await call('GET', `/api/courses/${ID}`, 'stu')).body.grades[0].studentName, 'Pema');
  fs.store.set('groups/g1', { ...fs.store.get('groups/g1'), anonymousMarking: false });
  all = (await call('GET', `/api/courses/${ID}`, 'lec')).body.grades;
  assert.deepEqual(all.map((g) => g.studentName), ['Pema', 'Dorji']);
  fs.store.set('groups/g1', { ...fs.store.get('groups/g1'), anonymousMarking: true, gradesReleased: true });
  all = (await call('GET', `/api/courses/${ID}`, 'lec')).body.grades;
  assert.deepEqual(all.map((g) => g.studentName), ['Pema', 'Dorji']);
});

test('PEER-65: anonymous marking is on unless the lecturer turns it off', () => {
  const body = { title: 'Lab', brief: 'Do it', deadline: '2026-12-30T17:00:00Z', groupCount: 2, groupSize: 3, rubric: { time: 0.25, edits: 0.25, writing: 0.25, tasks: 0.25 } };
  assert.equal(assignmentBody.parse(body).anonymousMarking, true);
  assert.equal(assignmentBody.parse({ ...body, anonymousMarking: false }).anonymousMarking, false);
  assert.equal(assignmentPatch.parse({ anonymousMarking: false }).anonymousMarking, false);
  assert.equal(assignmentPatch.safeParse({ anonymousMarking: 'no' }).success, false);
});

test('PEER-37: editing and deleting modules, announcements, assignments and groups', async () => {
  store.updateCourse = record('updateCourse', { id: ID });
  store.deleteCourse = record('deleteCourse');
  store.editAnnouncement = record('editAnnouncement', { id: ID });
  store.deleteAnnouncement = record('deleteAnnouncement');
  store.deleteAssignment = record('deleteAssignment');
  store.deleteGroup = record('deleteGroup', { id: 'group-1' });
  assert.equal((await call('PATCH', `/api/courses/${ID}`, 'lec', { title: ' Networks ' })).status, 200);
  assert.equal((await call('DELETE', `/api/courses/${ID}`, 'lec')).status, 200);
  assert.equal((await call('PATCH', `/api/courses/${ID}/announcements/${ID}`, 'lec', { body: 'Room 4 instead' })).status, 200);
  assert.equal((await call('DELETE', `/api/courses/${ID}/announcements/${ID}`, 'lec')).status, 200);
  assert.equal((await call('DELETE', `/api/assignments/${ID}`, 'lec')).status, 200);
  assert.equal((await call('DELETE', `/api/assignments/${ID}/groups/group-1`, 'lec')).status, 200);
  assert.deepEqual(calls.map((c) => c[0]), ['updateCourse', 'deleteCourse', 'editAnnouncement', 'deleteAnnouncement', 'deleteAssignment', 'deleteGroup']);
  // The acting lecturer comes from the profile; the bodies are cleaned.
  assert.equal(calls[0][1].name, 'Karma');
  assert.deepEqual(calls[0][3], { title: 'Networks' });
  assert.deepEqual(calls[2].slice(2), [ID, ID, { body: 'Room 4 instead' }]);
  assert.deepEqual(calls[5].slice(2), [ID, 'group-1']);
  // Bad ids and bodies.
  assert.equal((await call('DELETE', `/api/courses/${ID}/announcements/nope`, 'lec')).status, 404);
  assert.equal((await call('DELETE', `/api/assignments/${ID}/groups/a.b`, 'lec')).status, 404);
  assert.equal((await call('PATCH', `/api/courses/${ID}`, 'lec', {})).body.code, 'INVALID_BODY');
  assert.equal((await call('PATCH', `/api/courses/${ID}/announcements/${ID}`, 'lec', { body: '  ' })).body.code, 'INVALID_BODY');
  assert.equal(calls.length, 6);
});

test('PEER-37: what a module or assignment edit accepts', () => {
  assert.equal(coursePatch.safeParse({ code: 'x' }).success, false);
  assert.equal(coursePatch.safeParse({ description: '' }).success, true, 'a description can be cleared');
  assert.equal(coursePatch.safeParse({ classId: ID }).success, false, 'a module stays in its class');
  assert.equal(assignmentPatch.safeParse({ title: 'Final report' }).success, true);
  assert.equal(assignmentPatch.safeParse({ brief: '' }).success, false);
  assert.equal(assignmentPatch.safeParse({ deadline: new Date().toISOString() }).success, false, 'deadlines change through extensions');
  assert.equal(assignmentPatch.safeParse({}).success, false);
});
