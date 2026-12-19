// POST /api/groups/:groupId/invite-notice (PEER-38): only someone in the workspace tells someone
// else in it, and the notification is the server's.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { fakeFirestore } from '../jobs/deadlines/fakeFirestore.js';
import { INVITE_LIMIT, createNotificationRouter } from './routes.js';

const TOKENS = Object.fromEntries(
  [['stu', 'student'], ['stu2', 'student'], ['out', 'student'], ['lec', 'lecturer'], ['boss', 'superAdmin']].map(([uid, role]) => [uid, { uid, email: `${uid}@x.bt`, role }])
);
let fs;
let server;
let base;
let clock = 0;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createNotificationRouter({ getClients: () => ({ auth: fakeAuth({ tokens: TOKENS }), db: fs }), now: () => clock }));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  clock += INVITE_LIMIT.windowMs;
  fs = fakeFirestore({
    'groups/g1': { name: 'Essay team', memberIds: ['stu', 'stu2'], lecturerIds: ['lec'] },
    'users/stu': { name: 'Pema' },
  });
});

const send = async (token, groupId, body) => {
  const res = await fetch(`${base}/api/groups/${groupId}/invite-notice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

test('a member tells someone they added; the link stays in the app', async () => {
  assert.equal((await send('stu', 'g1', { uid: 'stu2' })).status, 200);
  const note = fs.store.get('users/stu2/notifications/invite_g1');
  assert.deepEqual(
    [note.type, note.actorName, note.actorUid, note.message, note.link, note.read],
    ['invite', 'Pema', 'stu', 'added you to "Essay team".', { view: 'workspace', groupId: 'g1' }, false]
  );
  assert.equal((await send('stu', 'g1', { uid: 'lec' })).status, 200, 'a lecturer of the workspace too');
});

test('nobody outside the workspace sends one, and only to someone in it', async () => {
  assert.equal((await send(null, 'g1', { uid: 'stu2' })).status, 401);
  assert.equal((await send('boss', 'g1', { uid: 'stu2' })).status, 403);
  assert.equal((await send('out', 'g1', { uid: 'stu2' })).body.code, 'NOT_FOUND');
  assert.equal((await send('stu', 'nope', { uid: 'stu2' })).body.code, 'NOT_FOUND');
  assert.equal((await send('stu', 'g1', { uid: 'out' })).body.code, 'NOT_A_MEMBER');
  assert.equal((await send('stu', 'g1', { uid: 'stu' })).body.code, 'NOT_A_MEMBER');
  assert.equal((await send('stu', 'g1', { uid: 'stu2', message: 'Click here' })).body.code, 'INVALID_BODY');
  assert.equal((await send('stu', 'a.b', { uid: 'stu2' })).status, 404);
  assert.equal([...fs.store.keys()].some((k) => k.includes('/notifications/')), false);
});

const find = async (token, groupId, body) => {
  const res = await fetch(`${base}/api/groups/${groupId}/find-person`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

// PEER-53: profiles are private, so the server finds the account to add.
test('a member finds an account by email: only its uid and name, and the role must fit', async () => {
  fs.store.set('users/new', { name: 'Karma', email: 'karma@x.bt', role: 'student' });
  fs.store.set('users/teach', { name: 'Dr Dorji', email: 'dorji@x.bt', role: 'lecturer' });
  const ok = await find('stu', 'g1', { email: ' KARMA@x.bt ', role: 'student' });
  assert.deepEqual([ok.status, ok.body], [200, { uid: 'new', name: 'Karma' }]);
  assert.deepEqual((await find('stu', 'g1', { email: 'dorji@x.bt', role: 'lecturer' })).body, { uid: 'teach', name: 'Dr Dorji' });
  assert.equal((await find('stu', 'g1', { email: 'dorji@x.bt', role: 'student' })).body.code, 'NOT_STUDENT_ACCOUNT');
  assert.equal((await find('stu', 'g1', { email: 'karma@x.bt', role: 'lecturer' })).body.code, 'NOT_A_LECTURER');
  assert.equal((await find('stu', 'g1', { email: 'nobody@x.bt', role: 'student' })).body.code, 'NO_ACCOUNT');
});

test('nobody outside the workspace looks people up', async () => {
  fs.store.set('users/new', { name: 'Karma', email: 'karma@x.bt', role: 'student' });
  assert.equal((await find(null, 'g1', { email: 'karma@x.bt', role: 'student' })).status, 401);
  assert.equal((await find('boss', 'g1', { email: 'karma@x.bt', role: 'student' })).status, 403);
  assert.equal((await find('out', 'g1', { email: 'karma@x.bt', role: 'student' })).body.code, 'NOT_FOUND');
  assert.equal((await find('stu', 'g1', { email: 'not-an-email', role: 'student' })).body.code, 'INVALID_BODY');
  assert.equal((await find('stu', 'g1', { email: 'karma@x.bt', role: 'superAdmin' })).body.code, 'INVALID_BODY');
});

test('sending again replaces the one notification; there is a limit per person', async () => {
  for (let i = 0; i < INVITE_LIMIT.max; i += 1) assert.equal((await send('stu', 'g1', { uid: 'stu2' })).status, 200);
  assert.equal((await send('stu', 'g1', { uid: 'stu2' })).status, 429);
  assert.equal([...fs.store.keys()].filter((k) => k.startsWith('users/stu2/notifications/')).length, 1);
});

// PEER-57: a lecturer who commented on handed-in work tells the group.
const tell = async (token, groupId, body) => {
  const res = await fetch(`${base}/api/groups/${groupId}/feedback-notice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

test('PEER-57: after commenting, the lecturer tells each student once per document', async () => {
  fs.store.set('groups/g1', { name: 'Essay team', memberIds: ['stu', 'stu2'], lecturerIds: ['lec'], submittedToLecturers: ['lec'] });
  fs.store.set('users/lec', { name: 'Dr Tashi' });
  fs.store.set('groups/g1/feedback/c1', { lecturerId: 'lec', fileId: 'f1', comment: 'Good' });
  const res = await tell('lec', 'g1', { fileId: 'f1' });
  assert.deepEqual([res.status, res.body.told], [200, 2]);
  const note = fs.store.get('users/stu2/notifications/feedback_g1_f1');
  assert.deepEqual(
    [note.type, note.actorName, note.message, note.link],
    ['comment', 'Dr Tashi', 'commented on your handed-in work in "Essay team".', { view: 'workspace', groupId: 'g1', fileId: 'f1' }]
  );
  assert.ok(fs.store.get('users/stu/notifications/feedback_g1_f1'));
  assert.equal(fs.store.get('users/lec/notifications/feedback_g1_f1'), undefined, 'not the lecturer');
});

test('PEER-57: only a lecturer the work was handed to, and only with a comment of theirs', async () => {
  fs.store.set('groups/g1/feedback/c1', { lecturerId: 'lec', fileId: 'f1', comment: 'Good' });
  // Not handed in to this lecturer yet.
  assert.equal((await tell('lec', 'g1', { fileId: 'f1' })).body.code, 'NOT_FOUND');
  fs.store.set('groups/g1', { name: 'Essay team', memberIds: ['stu', 'stu2'], lecturerIds: ['lec'], submittedToLecturers: ['lec'] });
  assert.equal((await tell('lec', 'g1', { fileId: 'f2' })).body.code, 'NO_FEEDBACK');
  assert.equal((await tell('stu', 'g1', { fileId: 'f1' })).status, 403);
  assert.equal((await tell(null, 'g1', { fileId: 'f1' })).status, 401);
  assert.equal((await tell('lec', 'nope', { fileId: 'f1' })).body.code, 'NOT_FOUND');
  assert.equal((await tell('lec', 'g1', { fileId: 'f/1' })).body.code, 'INVALID_BODY');
  assert.equal((await tell('lec', 'g1', { fileId: 'f1', message: 'x' })).body.code, 'INVALID_BODY');
  assert.equal(fs.store.get('users/stu/notifications/feedback_g1_f2'), undefined);
});
