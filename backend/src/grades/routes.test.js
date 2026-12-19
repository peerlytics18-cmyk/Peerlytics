// PEER-59: releasing grades and the assignment overview, on the fake Firestore.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { fakeFirestore } from '../jobs/deadlines/fakeFirestore.js';
import { createGradesRouter } from './routes.js';
import { hideGradesOnHandIn } from './store.js';
import { labelsFor } from '../../../src/utils/anonymous.js';

const A = '11111111-1111-4111-8111-111111111111';
const TOKENS = Object.fromEntries(
  [['lec', 'lecturer'], ['other', 'lecturer'], ['stu', 'student']].map(([uid, role]) => [uid, { uid, email: `${uid}@x.bt`, role }])
);
let fs;
let server;
let base;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createGradesRouter({ getClients: () => ({ auth: fakeAuth({ tokens: TOKENS }), db: fs }), now: () => Date.parse('2026-12-20T10:00:00Z') }));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  const group = (name, more) => ({ name, assignmentId: A, assignmentTitle: 'Essay', lecturerIds: ['lec'], memberIds: [], memberNames: {}, submittedToLecturers: [], ...more });
  fs = fakeFirestore({
    'users/lec': { name: 'Dr Tashi' },
    [`assignments/${A}`]: { courseId: 'c1', title: 'Essay', deadline: '2026-12-30T17:00' },
    'courses/c1': { lecturerIds: ['lec'] },
    'groups/g1': group('Group 1', { memberIds: ['s1', 's2'], memberNames: { s1: 'Pema', s2: 'Dorji' }, submittedToLecturers: ['lec'], gradesReleased: false }),
    'groups/g2': group('Group 2', { memberIds: ['s3'], memberNames: { s3: 'Karma' } }),
    'groups/g3': group('Group 3'), // empty
    'groups/g1/grades/s1': { grade: 7 },
    'groups/g1/tasks/t1': { assigneeId: 's1', done: true },
    'groups/g1/tasks/t2': { assigneeId: 's1', done: false },
    'analytics/g1/members/s1': { edits: 40, timeSpent: 55.4 },
    'analytics/g2/members/s3': { edits: 0, timeSpent: 0 },
  });
});

const call = async (method, path, token, body) => {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
};

test('PEER-59: hand-in hides grades until they are released, unless already released', () => {
  assert.deepEqual(hideGradesOnHandIn({}), { gradesReleased: false });
  assert.deepEqual(hideGradesOnHandIn({ gradesReleased: false }), { gradesReleased: false });
  assert.deepEqual(hideGradesOnHandIn({ gradesReleased: true }), {});
});

test('PEER-59: a lecturer releases a group handed in to them; each student is told once', async () => {
  const res = await call('POST', '/groups/g1/release-grades', 'lec', {});
  assert.deepEqual([res.status, res.body], [200, { released: 1 }]);
  const g = fs.store.get('groups/g1');
  assert.deepEqual([g.gradesReleased, g.gradesReleasedBy], [true, 'lec']);
  const note = fs.store.get('users/s2/notifications/grades_g1');
  assert.deepEqual([note.actorName, note.message, note.link], ['Dr Tashi', 'released the grades for "Essay".', { view: 'workspace', groupId: 'g1' }]);
  assert.deepEqual((await call('POST', '/groups/g1/release-grades', 'lec', {})).body, { released: 0 }, 'again does nothing');
});

test('PEER-59: only a lecturer the work was handed to releases it', async () => {
  assert.equal((await call('POST', '/groups/g2/release-grades', 'lec', {})).body.code, 'GROUP_NOT_FOUND', 'not handed in');
  assert.equal((await call('POST', '/groups/g1/release-grades', 'other', {})).body.code, 'GROUP_NOT_FOUND');
  assert.equal((await call('POST', '/groups/g1/release-grades', 'stu', {})).status, 403);
  assert.equal((await call('POST', '/groups/g1/release-grades', null, {})).status, 401);
  assert.equal((await call('POST', '/groups/g1/release-grades', 'lec', { all: true })).body.code, 'INVALID_BODY');
  assert.equal(fs.store.get('groups/g1').gradesReleased, false);
});

test('PEER-59: releasing an assignment releases what was handed in and counts the rest', async () => {
  const res = await call('POST', `/assignments/${A}/release-grades`, 'lec', {});
  assert.deepEqual(res.body, { released: 1, notHandedIn: 1 });
  assert.equal(fs.store.get('groups/g2').gradesReleased, undefined);
  assert.equal((await call('POST', `/assignments/${A}/release-grades`, 'other', {})).body.code, 'ASSIGNMENT_NOT_FOUND');
  assert.equal((await call('POST', '/assignments/not-a-uuid/release-grades', 'lec', {})).body.code, 'NOT_FOUND');
});

test('PEER-59: the overview has counts only, for the lecturer who teaches it', async () => {
  const res = await call('GET', `/assignments/${A}/overview`, 'lec');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.assignment, { id: A, title: 'Essay', deadline: '2026-12-30T17:00', individual: false });
  assert.deepEqual(res.body.groups.map((g) => [g.name, g.handedIn, g.released, g.anonymous]), [['Group 1', true, false, true], ['Group 2', false, false, false]], 'empty groups are left out');
  // PEER-65: handed in and not released, so labels instead of names (sorted by label).
  const l = labelsFor({ id: 'g1', memberIds: ['s1', 's2'], memberNames: { s1: 'Pema', s2: 'Dorji' } });
  const s1 = { uid: 's1', name: l.get('s1'), started: true, edits: 40, minutes: 55, tasksAssigned: 2, tasksDone: 1, graded: true };
  const s2 = { uid: 's2', name: l.get('s2'), started: false, edits: 0, minutes: 0, tasksAssigned: 0, tasksDone: 0, graded: false };
  assert.deepEqual(res.body.groups[0].students, l.get('s1') < l.get('s2') ? [s1, s2] : [s2, s1]);
  assert.equal(JSON.stringify(res.body).includes('Pema'), false);
  assert.equal(res.body.groups[1].students[0].name, 'Karma', 'not handed in: names');
  assert.equal(JSON.stringify(res.body).includes('html'), false);
  assert.equal((await call('GET', `/assignments/${A}/overview`, 'other')).body.code, 'ASSIGNMENT_NOT_FOUND');
  assert.equal((await call('GET', `/assignments/${A}/overview`, 'stu')).status, 403);
});

test('PEER-65: with anonymous marking off, or once released, the overview shows names', async () => {
  fs.store.set('groups/g1', { ...fs.store.get('groups/g1'), anonymousMarking: false });
  let names = (await call('GET', `/assignments/${A}/overview`, 'lec')).body.groups[0].students.map((s) => s.name);
  assert.deepEqual(names, ['Dorji', 'Pema']);
  fs.store.set('groups/g1', { ...fs.store.get('groups/g1'), anonymousMarking: true });
  await call('POST', '/groups/g1/release-grades', 'lec', {});
  names = (await call('GET', `/assignments/${A}/overview`, 'lec')).body.groups[0].students.map((s) => s.name);
  assert.deepEqual(names, ['Dorji', 'Pema']);
});

test('PEER-59: a large assignment is released in batches of at most 500 writes', async () => {
  const sizes = [];
  const batch = fs.batch.bind(fs);
  fs.batch = () => {
    const b = batch();
    let n = 0;
    return { set: (...a) => { n += 1; b.set(...a); }, update: (...a) => { n += 1; b.update(...a); }, delete: b.delete, commit: () => { sizes.push(n); return b.commit(); } };
  };
  for (let i = 0; i < 120; i += 1) {
    const ids = [1, 2, 3, 4].map((k) => `m${i}-${k}`);
    await fs.collection('groups').doc(`big${i}`).set({ name: `Big ${i}`, assignmentId: A, assignmentTitle: 'Essay', lecturerIds: ['lec'], memberIds: ids, memberNames: {}, submittedToLecturers: ['lec'], gradesReleased: false });
  }
  const res = await call('POST', `/assignments/${A}/release-grades`, 'lec', {});
  assert.equal(res.body.released, 121); // g1 too
  assert.ok(sizes.length > 1 && sizes.every((n) => n <= 500), String(sizes));
});
