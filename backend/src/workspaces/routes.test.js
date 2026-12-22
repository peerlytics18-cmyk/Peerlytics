import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { createWorkspaceRouter } from './routes.js';
import { WorkspaceError } from './store.js';

let server;
let url;
let made;
let refuse;
const tokens = Object.fromEntries(
  [['stu', 'student'], ['lec', 'lecturer'], ['ca', 'collegeAdmin'], ['sa', 'superAdmin'], ['new', undefined]].map(([uid, role]) => [uid, { uid, role }])
);

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createWorkspaceRouter({
    getClients: () => ({ auth: fakeAuth({ tokens }), db: {} }),
    create: async ({ user, name, deadline }) => {
      if (refuse) throw refuse;
      made.push({ uid: user.uid, name, deadline });
      return { id: 'g1', name };
    },
  }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  url = `http://127.0.0.1:${server.address().port}/api/workspaces`;
});
after(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => { made = []; refuse = null; });

async function post(token, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('only students and lecturers make workspaces', async () => {
  assert.equal((await post(null, { name: 'A' })).status, 401);
  assert.equal((await post('new', { name: 'A' })).body.code, 'NO_ROLE');
  for (const who of ['ca', 'sa']) assert.equal((await post(who, { name: 'A' })).status, 403);
  for (const who of ['stu', 'lec']) assert.equal((await post(who, { name: ' Team ' })).status, 201);
  assert.deepEqual(made, [{ uid: 'stu', name: 'Team', deadline: null }, { uid: 'lec', name: 'Team', deadline: null }]);
});

test('the body is checked, and the owner and limits cannot be sent', async () => {
  for (const body of [{}, { name: ' ' }, { name: 'A', deadline: 'tomorrow' }, { name: 'A', ownerId: 'x' }, { name: 'A', maxPeople: 99 }]) {
    assert.equal((await post('stu', body)).body.code, 'INVALID_BODY', JSON.stringify(body));
  }
  assert.equal(made.length, 0);
});

test('a past deadline is answered with 400 and a message', async () => {
  refuse = new WorkspaceError(400, 'DEADLINE_IN_PAST');
  const r = await post('stu', { name: 'Third' });
  assert.deepEqual([r.status, r.body.code], [400, 'DEADLINE_IN_PAST']);
  assert.match(r.body.error, /deadline must be in the future/);
});
