import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import express from 'express';
import { createAccountRouter } from './routes.js';
import { fakeAuth, fakeDb } from '../auth/testFakes.js';

const DAY = 86_400_000;
let clock = Date.UTC(2026, 11, 17);
let clients;
let server;
let url;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createAccountRouter({ getClients: () => clients, now: () => clock }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  url = `http://127.0.0.1:${server.address().port}/api/account/name`;
});
after(() => new Promise((resolve) => server.close(resolve)));

function setup(role = 'student', docs = {}) {
  const auth = fakeAuth({ tokens: { tok: { uid: `u-${role}`, email: 'u@x.bt', role, collegeId: role === 'lecturer' ? 'cst' : null } } });
  auth.updateUser = async () => {};
  clients = { auth, db: fakeDb({ [`users/u-${role}`]: { name: 'Old' }, ...docs }) };
  return clients.db.store;
}
const rename = async (name, token = 'tok', body = { name }) => {
  const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test('every role changes its own name, once in 30 days', async () => {
  for (const role of ['student', 'lecturer', 'collegeAdmin', 'superAdmin']) {
    const store = setup(role);
    const start = clock;
    assert.deepEqual(await rename('  New name '), { status: 200, body: { name: 'New name', nextChangeAt: start + 30 * DAY } });
    assert.equal(store.get(`users/u-${role}`).name, 'New name');
    clock = start + 29 * DAY;
    assert.equal((await rename('Third')).body.code, 'NAME_TOO_SOON');
    assert.equal(store.get(`users/u-${role}`).name, 'New name');
    clock = start + 30 * DAY;
    assert.equal((await rename('Third')).status, 200);
  }
});

test("a lecturer's seat shows the new name", async () => {
  const store = setup('lecturer', { 'colleges/cst/seats/u-lecturer': { name: 'Old', since: 1 } });
  await rename('New');
  assert.deepEqual(store.get('colleges/cst/seats/u-lecturer'), { name: 'New', since: 1 });
});

test('a test notification goes to your own inbox only, three a minute', async () => {
  const store = setup();
  const send = () => fetch(url.replace('/name', '/test-notification'), { method: 'POST', headers: { Authorization: 'Bearer tok' } });
  for (let i = 0; i < 3; i += 1) assert.equal((await send()).status, 201);
  assert.equal((await send()).status, 429);
  const written = [...store.entries()].filter(([k]) => k.includes('/notifications/'));
  assert.equal(written.length, 3);
  assert.ok(written.every(([k, v]) => k.startsWith('users/u-student/notifications/') && v.type === 'info' && v.link === null && v.read === false));
});

test('the same name, an empty one, extra fields and no sign-in are refused', async () => {
  const store = setup();
  assert.equal((await rename('Old')).body.code, 'NAME_UNCHANGED');
  assert.equal((await rename('   ')).body.code, 'INVALID_BODY');
  assert.equal((await rename('x'.repeat(101))).body.code, 'INVALID_BODY');
  assert.equal((await rename('N', 'tok', { name: 'N', nameChangedAt: 0 })).body.code, 'INVALID_BODY');
  assert.equal((await rename('N', null)).status, 401);
  assert.deepEqual(store.get('users/u-student'), { name: 'Old' });
});

test('PEER-60: signing out everywhere revokes only your own sign-ins', async () => {
  setup();
  const go = (body) => fetch(url.replace('/name', '/sign-out-everywhere'), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' }, body: JSON.stringify(body) });
  assert.equal((await go({ uid: 'someone-else' })).status, 400);
  const res = await go({});
  assert.deepEqual([res.status, await res.json()], [200, { signedOut: true }]);
  assert.deepEqual(clients.auth.calls.revokeRefreshTokens, ['u-student']);
});
