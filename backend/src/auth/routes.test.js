import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { createAuthRouter } from './routes.js';
import { fakeAuth, fakeDb } from './testFakes.js';

let clients = null;
let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createAuthRouter({ getClients: () => clients }));
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

function setup({ users = {}, tokens = {}, docs = {} } = {}) {
  clients = { auth: fakeAuth({ users, tokens }), db: fakeDb(docs) };
  return clients;
}

async function call(method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const newUser = { uid: 'new-1', email: 'new@example.com' };
const student = { uid: 'stu-1', email: 's@example.com', role: 'student', collegeId: null };
const admin = { uid: 'sa-1', email: 'a@example.com', role: 'superAdmin', collegeId: null };

function standardSetup(extra = {}) {
  return setup({
    users: {
      'new-1': {},
      'stu-1': { customClaims: { role: 'student', collegeId: null } },
      'sa-1': { customClaims: { role: 'superAdmin', collegeId: null } },
      ...extra.users,
    },
    tokens: { newTok: newUser, stuTok: student, adminTok: admin, ...extra.tokens },
    docs: extra.docs,
  });
}

describe('requireAuth', () => {
  beforeEach(() => standardSetup({ tokens: { old: 'auth/id-token-expired', revoked: 'auth/id-token-revoked' } }));

  test('401 NO_TOKEN without a Bearer header', async () => {
    const r = await call('GET', '/api/auth/me');
    assert.equal(r.status, 401);
    assert.equal(r.body.code, 'NO_TOKEN');
    assert.ok(r.body.error);
  });

  test('401 TOKEN_INVALID for a bad token', async () => {
    const r = await call('GET', '/api/auth/me', { token: 'garbage' });
    assert.deepEqual([r.status, r.body.code], [401, 'TOKEN_INVALID']);
  });

  test('401 TOKEN_EXPIRED and TOKEN_REVOKED from the Admin SDK codes', async () => {
    assert.equal((await call('GET', '/api/auth/me', { token: 'old' })).body.code, 'TOKEN_EXPIRED');
    assert.equal((await call('GET', '/api/auth/me', { token: 'revoked' })).body.code, 'TOKEN_REVOKED');
  });

  test('503 AUTH_UNAVAILABLE when the Admin SDK is not configured', async () => {
    clients = null;
    const r = await call('GET', '/api/auth/me', { token: 'stuTok' });
    assert.deepEqual([r.status, r.body.code], [503, 'AUTH_UNAVAILABLE']);
  });
});

describe('GET /api/auth/me', () => {
  beforeEach(() => standardSetup());

  test('works before a role is picked', async () => {
    const r = await call('GET', '/api/auth/me', { token: 'newTok' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { uid: 'new-1', email: 'new@example.com', role: null, collegeId: null, invite: null });
  });

  test('returns the role from the claims and ignores unknown roles', async () => {
    assert.equal((await call('GET', '/api/auth/me', { token: 'stuTok' })).body.role, 'student');
    clients.auth = fakeAuth({ tokens: { odd: { uid: 'x', role: 'admin' } } });
    assert.equal((await call('GET', '/api/auth/me', { token: 'odd' })).body.role, null);
  });
});

describe('account setup: nobody chooses a role', () => {
  const invited = { uid: 'lec-v', email: 'Tashi@cst.edu.bt', email_verified: true };
  const docs = () => ({ 'lecturerInvites/tashi@cst.edu.bt': { email: 'tashi@cst.edu.bt', collegeId: 'col-cst', collegeName: 'CST' } });
  const person = (uid, email, extra = {}) => ({ uid, email, email_verified: true, ...extra });
  const start = (token, users = {}) => setup({ users: { [token.uid]: {}, ...users }, tokens: { t: token }, docs: docs() });
  const post = (path, body = {}) => call('POST', `/api/auth/${path}`, { token: 't', body });

  test('a verified address that was not invited gets a free student account', async () => {
    const c = start(person('new-1', 'new@example.com'));
    const r = await post('setup');
    assert.deepEqual([r.status, r.body], [200, { role: 'student', collegeId: null, collegeName: null }]);
    assert.deepEqual(c.auth.users['new-1'].customClaims, { role: 'student', collegeId: null });
    assert.equal(c.db.store.get('users/new-1').role, 'student');
  });

  test('another address at the same college is still a student', async () => {
    start(person('stu-9', 'someone.else@cst.edu.bt'));
    assert.equal((await post('setup')).body.role, 'student');
  });

  test('the invited address becomes a lecturer there, once, with an audit entry', async () => {
    const c = start(invited);
    const r = await post('setup');
    assert.deepEqual(r.body, { role: 'lecturer', collegeId: 'col-cst', collegeName: 'CST' });
    assert.deepEqual(c.auth.users['lec-v'].customClaims, { role: 'lecturer', collegeId: 'col-cst' });
    assert.equal(c.db.store.has('lecturerInvites/tashi@cst.edu.bt'), false);
    const audit = [...c.db.store].filter(([k]) => k.startsWith('auditLog/')).map(([, v]) => v.action);
    assert.deepEqual(audit, ['Lecturer joined']);
  });

  test('an unverified address gets nothing, even when it was invited', async () => {
    const c = start({ ...invited, email_verified: false });
    for (const path of ['setup', 'accept-invite']) assert.ok((await post(path)).status >= 400);
    assert.equal((await post('setup')).body.code, 'EMAIL_NOT_VERIFIED');
    assert.equal((await call('GET', '/api/auth/me', { token: 't' })).body.invite, null);
    assert.equal(c.auth.calls.setCustomUserClaims.length, 0);
  });

  test('a role sent in the body is refused', async () => {
    const c = start(person('new-1', 'new@example.com'));
    for (const role of ['lecturer', 'collegeAdmin', 'superAdmin']) assert.equal((await post('setup', { role })).body.code, 'INVALID_BODY');
    assert.equal(c.auth.calls.setCustomUserClaims.length, 0);
  });

  test('an account that has a role keeps it', async () => {
    const c = start(person('lec-v', invited.email), { 'lec-v': { customClaims: { role: 'student', collegeId: null } } });
    assert.equal((await post('setup')).body.role, 'student');
    assert.equal(c.auth.calls.setCustomUserClaims.length, 0);
  });

  test('a student with an account sees the invitation and accepts it', async () => {
    const c = start(person('lec-v', invited.email, { role: 'student' }), { 'lec-v': { customClaims: { role: 'student', collegeId: null } } });
    assert.deepEqual((await call('GET', '/api/auth/me', { token: 't' })).body.invite, { collegeName: 'CST', role: 'lecturer' });
    assert.equal((await post('accept-invite')).body.role, 'lecturer');
    assert.equal(c.auth.users['lec-v'].customClaims.collegeId, 'col-cst');
    assert.equal((await post('accept-invite')).body.code, 'INVITE_NOT_FOUND');
  });

  test('admins and lecturers of another college cannot accept', async () => {
    start(person('lec-v', invited.email), { 'lec-v': { customClaims: { role: 'collegeAdmin', collegeId: 'x' } } });
    assert.equal((await post('accept-invite')).status, 403);
    start(person('lec-v', invited.email), { 'lec-v': { customClaims: { role: 'lecturer', collegeId: 'other' } } });
    assert.equal((await post('accept-invite')).body.code, 'AT_ANOTHER_COLLEGE');
  });
});

describe('POST /api/admin/users/:uid/role', () => {
  beforeEach(() => standardSetup({ docs: { 'colleges/cst': { name: 'CST' }, 'colleges/gcit': { name: 'GCIT' } } }));

  test('403 NO_ROLE for a user without a role', async () => {
    const r = await call('POST', '/api/admin/users/stu-1/role', { token: 'newTok', body: { role: 'lecturer' } });
    assert.deepEqual([r.status, r.body.code], [403, 'NO_ROLE']);
  });

  test('403 FORBIDDEN for a student, including on themselves', async () => {
    for (const uid of ['new-1', 'stu-1']) {
      const r = await call('POST', `/api/admin/users/${uid}/role`, { token: 'stuTok', body: { role: 'superAdmin' } });
      assert.deepEqual([r.status, r.body.code], [403, 'FORBIDDEN']);
    }
    assert.equal(clients.auth.calls.setCustomUserClaims.length, 0);
  });

  test('a superAdmin sets any role, writes the mirror and revokes the old tokens', async () => {
    const r = await call('POST', '/api/admin/users/stu-1/role', {
      token: 'adminTok',
      body: { role: 'collegeAdmin', collegeId: 'cst' },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { uid: 'stu-1', role: 'collegeAdmin', collegeId: 'cst' });
    assert.deepEqual(clients.auth.users['stu-1'].customClaims, { role: 'collegeAdmin', collegeId: 'cst' });
    assert.equal(clients.db.store.get('users/stu-1').role, 'collegeAdmin');
    assert.deepEqual(clients.auth.calls.revokeRefreshTokens, ['stu-1']);
  });

  test('collegeId defaults to null', async () => {
    const r = await call('POST', '/api/admin/users/new-1/role', { token: 'adminTok', body: { role: 'student' } });
    assert.deepEqual(r.body, { uid: 'new-1', role: 'student', collegeId: null });
  });

  test('a lecturer is always given a college that exists (PEER-35)', async () => {
    const without = await call('POST', '/api/admin/users/new-1/role', { token: 'adminTok', body: { role: 'lecturer' } });
    assert.deepEqual([without.status, without.body.code], [400, 'INVALID_BODY']);
    const unknown = await call('POST', '/api/admin/users/new-1/role', { token: 'adminTok', body: { role: 'lecturer', collegeId: 'nowhere' } });
    assert.deepEqual([unknown.status, unknown.body.code], [404, 'COLLEGE_NOT_FOUND']);
    const ok = await call('POST', '/api/admin/users/new-1/role', { token: 'adminTok', body: { role: 'lecturer', collegeId: 'cst' } });
    assert.deepEqual(ok.body, { uid: 'new-1', role: 'lecturer', collegeId: 'cst' });
    assert.equal(clients.db.store.get('users/new-1').collegeId, 'cst');
  });

  test('a lecturer who leaves the role or the college gives the seat back', async () => {
    for (const body of [{ role: 'student' }, { role: 'lecturer', collegeId: 'gcit' }]) {
      standardSetup({
        users: { 'lec-1': { customClaims: { role: 'lecturer', collegeId: 'cst' } } },
        docs: { 'colleges/cst': {}, 'colleges/gcit': {}, 'colleges/cst/seats/lec-1': { uid: 'lec-1' } },
      });
      const r = await call('POST', '/api/admin/users/lec-1/role', { token: 'adminTok', body });
      assert.equal(r.status, 200, JSON.stringify(body));
      assert.equal(clients.db.store.has('colleges/cst/seats/lec-1'), false, JSON.stringify(body));
    }
    // Staying a lecturer at the same college keeps it.
    standardSetup({
      users: { 'lec-1': { customClaims: { role: 'lecturer', collegeId: 'cst' } } },
      docs: { 'colleges/cst': {}, 'colleges/cst/seats/lec-1': { uid: 'lec-1' } },
    });
    await call('POST', '/api/admin/users/lec-1/role', { token: 'adminTok', body: { role: 'lecturer', collegeId: 'cst' } });
    assert.equal(clients.db.store.has('colleges/cst/seats/lec-1'), true);
  });

  test('PEER-41: a lecturer who stops teaching at the college hands over their classes and modules', async () => {
    const setup = () => standardSetup({
      users: { 'lec-1': { customClaims: { role: 'lecturer', collegeId: 'cst' } } },
      docs: {
        'colleges/cst': {},
        'users/lec-1': { name: 'One', role: 'lecturer', collegeId: 'cst' },
        'users/lec-2': { name: 'Two', email: 'two@cst.edu.bt', role: 'lecturer', collegeId: 'cst' },
        'users/lec-9': { name: 'Elsewhere', role: 'lecturer', collegeId: 'gcit' },
        'classes/c1': { name: '4IT', collegeId: 'cst', ownerId: 'lec-1', lecturerIds: ['lec-1'], lecturers: [{ uid: 'lec-1', name: 'One' }] },
        'courses/m1': { classId: 'c1', ownerId: 'lec-1', lecturerIds: ['lec-1'], lecturerName: 'One' },
        'groups/g1': { collegeId: 'cst', lecturerIds: ['lec-1'], submittedToLecturers: ['lec-1'] },
      },
    });
    const role = (body) => call('POST', '/api/admin/users/lec-1/role', { token: 'adminTok', body: { role: 'student', ...body } });

    setup();
    assert.deepEqual([(await role({})).status, (await role({})).body.code], [409, 'HAND_OVER_REQUIRED']);
    assert.equal(clients.auth.users['lec-1'].customClaims.role, 'lecturer', 'nothing changed');
    for (const successorId of ['lec-1', 'lec-9', 'nobody']) assert.equal((await role({ successorId })).body.code, 'SUCCESSOR_INVALID', successorId);

    const r = await role({ successorId: 'lec-2', reason: 'Now a student' });
    assert.equal(r.status, 200);
    const [c, m, g] = ['classes/c1', 'courses/m1', 'groups/g1'].map((k) => clients.db.store.get(k));
    assert.deepEqual([c.ownerId, c.lecturerIds, m.ownerId, m.lecturerName, g.lecturerIds, g.submittedToLecturers], ['lec-2', ['lec-2'], 'lec-2', 'Two', ['lec-2'], ['lec-2']]);
    assert.equal(clients.db.store.has('classes/c1/members/lec-2'), true);
    const audit = [...clients.db.store.entries()].find(([k]) => k.startsWith('auditLog/'))[1];
    assert.deepEqual([audit.details.handedTo, audit.details.modules], ['lec-2', 1]);

    // Staying a lecturer at the same college hands over nothing.
    setup();
    assert.equal((await role({ role: 'lecturer', collegeId: 'cst' })).status, 200);
    assert.equal(clients.db.store.get('courses/m1').ownerId, 'lec-1');
  });

  test('403 CANNOT_CHANGE_OWN_ROLE for a superAdmin on themselves', async () => {
    const r = await call('POST', '/api/admin/users/sa-1/role', { token: 'adminTok', body: { role: 'student' } });
    assert.deepEqual([r.status, r.body.code], [403, 'CANNOT_CHANGE_OWN_ROLE']);
    assert.equal(clients.auth.users['sa-1'].customClaims.role, 'superAdmin');
  });

  test('404 USER_NOT_FOUND for an unknown uid', async () => {
    const r = await call('POST', '/api/admin/users/nobody/role', { token: 'adminTok', body: { role: 'student' } });
    assert.deepEqual([r.status, r.body.code], [404, 'USER_NOT_FOUND']);
  });

  test('writes a write-once audit entry with who, what and why', async () => {
    const r = await call('POST', '/api/admin/users/stu-1/role', {
      token: 'adminTok',
      body: { role: 'lecturer', collegeId: 'cst', reason: 'Teaches CTE412' },
    });
    assert.equal(r.status, 200);
    const entries = [...clients.db.store.entries()].filter(([k]) => k.startsWith('auditLog/')).map(([, v]) => v);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].action, 'Role changed');
    assert.equal(entries[0].actorUid, 'sa-1');
    assert.equal(entries[0].reason, 'Teaches CTE412');
    assert.deepEqual(entries[0].details, { uid: 'stu-1', from: 'student', to: 'lecturer', collegeId: 'cst' });
  });

  test('mirrors collegeId next to the role', async () => {
    await call('POST', '/api/admin/users/stu-1/role', { token: 'adminTok', body: { role: 'collegeAdmin', collegeId: 'cst' } });
    assert.equal(clients.db.store.get('users/stu-1').collegeId, 'cst');
  });

  test('403 SUPERADMIN_LOCKED: no one is made or unmade a superAdmin through the API', async () => {
    standardSetup({ users: { 'sa-2': { customClaims: { role: 'superAdmin', collegeId: null } } } });
    const demote = await call('POST', '/api/admin/users/sa-2/role', { token: 'adminTok', body: { role: 'student' } });
    assert.deepEqual([demote.status, demote.body.code], [403, 'SUPERADMIN_LOCKED']);
    const promote = await call('POST', '/api/admin/users/stu-1/role', { token: 'adminTok', body: { role: 'superAdmin' } });
    assert.deepEqual([promote.status, promote.body.code], [403, 'SUPERADMIN_LOCKED']);
    assert.equal(clients.auth.calls.setCustomUserClaims.length, 0);
  });

  test('400 INVALID_BODY for an unknown role, extra fields, or a superAdmin with a college', async () => {
    for (const body of [{ role: 'admin' }, { role: 'student', name: 'x' }, { role: 'superAdmin', collegeId: 'cst' }, { role: 'collegeAdmin' }, {}]) {
      const r = await call('POST', '/api/admin/users/stu-1/role', { token: 'adminTok', body });
      assert.deepEqual([r.status, r.body.code], [400, 'INVALID_BODY'], JSON.stringify(body));
    }
    assert.equal(clients.auth.calls.setCustomUserClaims.length, 0);
  });
});

