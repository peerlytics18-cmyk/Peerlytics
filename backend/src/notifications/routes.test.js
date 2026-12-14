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

test('sending again replaces the one notification; there is a limit per person', async () => {
  for (let i = 0; i < INVITE_LIMIT.max; i += 1) assert.equal((await send('stu', 'g1', { uid: 'stu2' })).status, 200);
  assert.equal((await send('stu', 'g1', { uid: 'stu2' })).status, 429);
  assert.equal([...fs.store.keys()].filter((k) => k.startsWith('users/stu2/notifications/')).length, 1);
});
