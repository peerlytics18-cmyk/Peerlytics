import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApiClient, parseRetryAfter } from './client.js';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BILLING_API_METHODS, COLLEGE_API_METHODS, createApi } from './endpoints.js';

// A stub fetch that records calls and answers with the given status, body and headers.
function stubFetch({ status = 200, body = {}, headers = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers[name] ?? null },
      json: async () => body,
    };
  };
  return { fetchImpl, calls };
}

const user = (token = 'id-token-1') => {
  const forced = [];
  return { forced, getIdToken: async (force) => { forced.push(force); return token; } };
};

test('sends the ID token as a Bearer header on API calls', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { uid: 'u1', role: 'student' } });
  const api = createApi(createApiClient({ baseUrl: 'http://api', fetchImpl, getUser: () => user('tok') }));
  const me = await api.getMe();
  assert.deepEqual(me, { uid: 'u1', role: 'student' });
  assert.equal(calls[0].url, 'http://api/api/auth/me');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
});

test('POST bodies are JSON and keep the token', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { role: 'lecturer', collegeId: null } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.createWorkspace({ name: 'Team' });
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), { name: 'Team', deadline: null });
});

test('setting up an account sends no role: the server decides', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { collegeId: 'c1', collegeName: 'CST' } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  assert.deepEqual(await api.setupAccount(), { collegeId: 'c1', collegeName: 'CST' });
  assert.equal(calls[0].url, '/api/auth/setup');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, '{}');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
});

test('the admin calls use the right paths, methods and bodies', async () => {
  const { fetchImpl, calls } = stubFetch({ body: {} });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.setUserRole('a/b', 'lecturer');
  await api.listColleges();
  await api.createCollege({ name: 'CST', slug: 'cst' });
  await api.addLicence('c1', { plan: 'trial' });
  assert.deepEqual(calls.map((c) => [c.init.method ?? 'GET', c.url]), [
    ['POST', '/api/admin/users/a%2Fb/role'],
    ['GET', '/api/admin/colleges'],
    ['POST', '/api/admin/colleges'],
    ['POST', '/api/admin/colleges/c1/licences'],
  ]);
  assert.deepEqual(JSON.parse(calls[0].init.body), { role: 'lecturer' });
  assert.deepEqual(JSON.parse(calls[2].init.body), { name: 'CST', slug: 'cst' });
  for (const call of calls) assert.equal(call.init.headers.Authorization, 'Bearer tok');
});

test('/api/health is the one call sent without a token', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { status: 'ok' } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user() }));
  await api.healthCheck();
  assert.equal(calls[0].init.headers.Authorization, undefined);
});

test('no Authorization header when nobody is signed in', async () => {
  const { fetchImpl, calls } = stubFetch();
  await createApiClient({ fetchImpl, getUser: () => null }).request('/api/auth/me');
  assert.equal(calls[0].init.headers.Authorization, undefined);
});

test('authHeaders can force a token refresh after a role change', async () => {
  const u = user('fresh');
  const client = createApiClient({ fetchImpl: stubFetch().fetchImpl, getUser: () => u });
  assert.deepEqual(await client.authHeaders({ forceRefresh: true }), { Authorization: 'Bearer fresh' });
  assert.deepEqual(u.forced, [true]);
});

test('401 TOKEN_REVOKED signs the user out and throws with the code', async () => {
  const { fetchImpl } = stubFetch({ status: 401, body: { error: 'Please sign in again.', code: 'TOKEN_REVOKED' } });
  let signedOut = 0;
  const client = createApiClient({ fetchImpl, getUser: () => user(), onRevoked: async () => { signedOut += 1; } });
  await assert.rejects(client.request('/api/auth/me'), (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 401);
    assert.equal(err.code, 'TOKEN_REVOKED');
    assert.equal(err.message, 'Please sign in again.');
    return true;
  });
  assert.equal(signedOut, 1);
});

test('other 401s do not sign the user out', async () => {
  const { fetchImpl } = stubFetch({ status: 401, body: { error: 'Expired', code: 'TOKEN_EXPIRED' } });
  let signedOut = 0;
  const client = createApiClient({ fetchImpl, getUser: () => user(), onRevoked: async () => { signedOut += 1; } });
  await assert.rejects(client.request('/api/auth/me'), { code: 'TOKEN_EXPIRED' });
  assert.equal(signedOut, 0);
});

test('429 carries the wait time from Retry-After', async () => {
  const { fetchImpl } = stubFetch({ status: 429, body: { error: 'Too many requests' }, headers: { 'Retry-After': '42' } });
  await assert.rejects(createApiClient({ fetchImpl, getUser: () => null }).request('/api/check'), {
    status: 429,
    retryAfter: 42,
  });
});

test('parseRetryAfter reads seconds, HTTP dates and the body field', () => {
  const now = Date.parse('2026-10-18T10:00:00Z');
  assert.equal(parseRetryAfter('7', null, now), 7);
  assert.equal(parseRetryAfter('Sun, 18 Oct 2026 10:01:30 GMT', null, now), 90);
  assert.equal(parseRetryAfter(null, { retryAfter: 12.2 }, now), 13);
  assert.equal(parseRetryAfter('soon', {}, now), null);
});

test('an unreachable backend becomes a NETWORK_ERROR with status 0', async () => {
  const fetchImpl = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(createApiClient({ fetchImpl, getUser: () => null }).request('/api/auth/me'), {
    status: 0,
    code: 'NETWORK_ERROR',
  });
});

test('error without a JSON body falls back to the status in the message', async () => {
  const fetchImpl = async () => ({ ok: false, status: 502, headers: { get: () => null }, json: async () => { throw new Error('html'); } });
  await assert.rejects(createApiClient({ fetchImpl, getUser: () => null }).request('/api/x'), {
    message: 'Request failed (502)',
    status: 502,
  });
});

test('submitting sends only which file or folder, never its text', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { report: { id: 'r1' } } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  assert.deepEqual(await api.submitWork('g/1', { type: 'file', id: 'f1', text: 'mine' }), { report: { id: 'r1' } });
  await api.recheckWork('g1', 'r1');
  assert.deepEqual(calls.map((c) => [c.url, JSON.parse(c.init.body)]), [
    ['/api/groups/g%2F1/submission', { type: 'file', id: 'f1' }],
    ['/api/groups/g1/recheck', { reportId: 'r1' }],
  ]);
  // PEER-73: students no longer buy a check of one document.
  for (const name of ['getAiCheck', 'payAiCheck', 'runAiCheck']) assert.equal(api[name], undefined, name);
});

test('grantExtension encodes the group id in the path', async () => {
  const { fetchImpl, calls } = stubFetch();
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user() }));
  await api.grantExtension('g/1', { deadline: '2026-10-20T00:00:00Z', reason: 'ill' });
  assert.equal(calls[0].url, '/api/groups/g%2F1/extension');
});

test('the billing and college calls use the right paths, methods and bodies', async () => {
  const { fetchImpl, calls } = stubFetch({ body: {} });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.setUserRole('u1', 'collegeAdmin', { collegeId: 'cst', reason: 'Head of IT' });
  await api.createSubscription({ collegeId: 'cst', planId: 'p', seats: 10, startOn: '2027-02-15', endOn: '2027-06-30' });
  await api.payInvoice('PL-2026-0001', { amountNu: 2500, paidOn: '2026-11-05', bankRef: 'JN1' });
  await api.topUpSubscription('s/1', { words: 5000 });
  await api.addSubscriptionSeats('s1', { seats: 5, reason: 'Late joiners' });
  await api.renewSubscription('s1', { startOn: '2027-07-01', endOn: '2027-12-15' });
  await api.suspendSubscription('s1', 'Bounced');
  await api.resumeSubscription('s1', 'Paid');
  await api.cancelSubscription('s1', 'Not wanted');
  await api.voidInvoice('PL-2026-0002', 'Wrong seats');
  await api.createPlan({ name: 'X' });
  await api.updatePlan('p1', { name: 'X' });
  await api.archivePlan('p1', true);
  await api.deletePlan('p1');
  await api.savePaymentSettings({ bank: 'BoB' });
  await api.addCollege({ name: 'CST', emailDomain: 'cst.edu.bt' });
  await api.appointCollegeAdmin('cst', { email: 'a@cst.edu.bt', reason: 'Head' });
  await api.setUserSuspended('u1', { suspended: true, reason: 'Left' });
  await api.getCollegeOverview();
  await api.getCollegeLecturers();
  await api.inviteLecturer('n@cst.edu.bt');
  await api.getCollegeCourses();
  await api.getCollegeUsage({ from: '2026-09', to: '2026-11' });
  await api.getCollegeUsage();
  await api.getCollegeActivity({ from: '2026-11-05', to: '' });
  assert.deepEqual(calls.map((c) => [c.init.method ?? 'GET', c.url]), [
    ['POST', '/api/admin/users/u1/role'],
    ['POST', '/api/billing/subscriptions'],
    ['POST', '/api/billing/invoices/PL-2026-0001/pay'],
    ['POST', '/api/billing/subscriptions/s%2F1/top-up'],
    ['POST', '/api/billing/subscriptions/s1/seats'],
    ['POST', '/api/billing/subscriptions/s1/renew'],
    ['POST', '/api/billing/subscriptions/s1/suspend'],
    ['POST', '/api/billing/subscriptions/s1/resume'],
    ['POST', '/api/billing/subscriptions/s1/cancel'],
    ['POST', '/api/billing/invoices/PL-2026-0002/void'],
    ['POST', '/api/billing/plans'],
    ['PUT', '/api/billing/plans/p1'],
    ['POST', '/api/billing/plans/p1/archive'],
    ['DELETE', '/api/billing/plans/p1'],
    ['PUT', '/api/billing/settings'],
    ['POST', '/api/billing/colleges'],
    ['POST', '/api/billing/colleges/cst/admins'],
    ['POST', '/api/billing/users/u1/suspension'],
    ['GET', '/api/college/overview'],
    ['GET', '/api/college/lecturers'],
    ['POST', '/api/college/invites'],
    ['GET', '/api/college/courses'],
    ['GET', '/api/college/usage?from=2026-09&to=2026-11'],
    ['GET', '/api/college/usage'],
    ['GET', '/api/college/activity?from=2026-11-05'],
  ]);
  assert.deepEqual(JSON.parse(calls[0].init.body), { role: 'collegeAdmin', collegeId: 'cst', reason: 'Head of IT' });
  assert.deepEqual(JSON.parse(calls[2].init.body), { amountNu: 2500, paidOn: '2026-11-05', bankRef: 'JN1' });
  assert.deepEqual(JSON.parse(calls[3].init.body), { words: 5000 });
  assert.deepEqual(JSON.parse(calls[4].init.body), { seats: 5, reason: 'Late joiners' });
  assert.deepEqual(JSON.parse(calls[9].init.body), { reason: 'Wrong seats' });
  assert.deepEqual(JSON.parse(calls[12].init.body), { archived: true });
  for (const call of calls) assert.equal(call.init.headers.Authorization, 'Bearer tok');
});

test('account edit and delete calls use the right paths, methods and bodies (PEER-35)', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { ok: true } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.editUser('u/1', { name: 'Dorji' });
  await api.deleteUser('u1', { reason: 'Left the college' });
  await api.editLecturer('le1', { name: 'Pema' });
  await api.deleteLecturer('le 1', { reason: 'Duplicate account' });
  assert.deepEqual(calls.map((c) => [c.init.method, c.url]), [
    ['PATCH', '/api/billing/users/u%2F1'],
    ['POST', '/api/billing/users/u1/delete'],
    ['PATCH', '/api/college/lecturers/le1'],
    ['POST', '/api/college/lecturers/le%201/delete'],
  ]);
  assert.deepEqual(calls.map((c) => JSON.parse(c.init.body)), [
    { name: 'Dorji' },
    { reason: 'Left the college' },
    { name: 'Pema' },
    { reason: 'Duplicate account' },
  ]);
  assert.ok(calls.every((c) => c.init.headers.Authorization === 'Bearer tok'));
});

test('institution edit and remove calls (PEER-36)', async () => {
  const { fetchImpl, calls } = stubFetch({ body: {} });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.editCollege('c/1', { name: 'CST', type: 'college', emailDomain: '' });
  await api.editCollege('c1', { name: 'CST', type: 'school', emailDomain: 'cst.edu.bt', reason: 'Renamed' });
  await api.removeCollege('c1', { reason: 'Closed' });
  assert.deepEqual(calls.map((c) => [c.init.method, c.url, JSON.parse(c.init.body)]), [
    ['PATCH', '/api/billing/colleges/c%2F1', { name: 'CST', type: 'college', emailDomain: '' }],
    ['PATCH', '/api/billing/colleges/c1', { name: 'CST', type: 'school', emailDomain: 'cst.edu.bt', reason: 'Renamed' }],
    ['POST', '/api/billing/colleges/c1/remove', { reason: 'Closed' }],
  ]);
});

test('college admin views and re-sent invitations (PEER-36)', async () => {
  const { fetchImpl, calls } = stubFetch({ body: {} });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.resendInvite('a b@cst.edu.bt');
  await api.getCollegeClasses();
  await api.getCollegeActivity();
  assert.deepEqual(calls.map((c) => [c.init.method ?? 'GET', c.url]), [
    ['POST', '/api/college/invites/a%20b%40cst.edu.bt/resend'],
    ['GET', '/api/college/classes'],
    ['GET', '/api/college/activity'],
  ]);
  assert.ok(calls.every((c) => c.init.headers.Authorization === 'Bearer tok'));
});

test('section calls go to the document\'s sections with the token (PEER-32)', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { ok: true } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.initSections('g 1', 'f1');
  await api.createSection('g1', 'f1', { title: 'Method' });
  await api.updateSection('g1', 'f1', 's1', { ownerId: null });
  await api.deleteSection('g1', 'f1', 's1');
  assert.deepEqual(calls.map((c) => [c.init.method, c.url]), [
    ['POST', '/api/groups/g%201/files/f1/sections/init'],
    ['POST', '/api/groups/g1/files/f1/sections'],
    ['PATCH', '/api/groups/g1/files/f1/sections/s1'],
    ['DELETE', '/api/groups/g1/files/f1/sections/s1'],
  ]);
  assert.deepEqual(JSON.parse(calls[1].init.body), { title: 'Method', parentId: null });
  assert.deepEqual(JSON.parse(calls[2].init.body), { ownerId: null });
  assert.ok(calls.every((c) => c.init.headers.Authorization === 'Bearer tok'));
});

// Every file under a folder, for the check below.
const filesIn = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? filesIn(path) : [path];
});

test('every billingApi and collegeApi call in the admin screens exists (PEER-36)', () => {
  const api = createApi(createApiClient({ fetchImpl: async () => ({}), getUser: () => null }));
  for (const name of [...BILLING_API_METHODS, ...COLLEGE_API_METHODS]) assert.equal(typeof api[name], 'function', name);
  const lists = { billingApi: new Set(BILLING_API_METHODS), collegeApi: new Set(COLLEGE_API_METHODS) };
  const used = [];
  for (const file of filesIn(join(import.meta.dirname, '..', 'admin')).filter((f) => /\.jsx?$/.test(f))) {
    for (const [, list, method] of readFileSync(file, 'utf8').matchAll(/\b(billingApi|collegeApi)\.(\w+)/g)) {
      used.push(method);
      assert.ok(lists[list].has(method), `${file} calls ${list}.${method}, which is not in the list`);
    }
  }
  // The check really read the screens.
  for (const m of ['editUser', 'deleteUser', 'editLecturer', 'deleteLecturer', 'getCollegeClasses']) assert.ok(used.includes(m), m);
});

test('PEER-37: module, announcement, assignment and group edit and delete calls', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { ok: true } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.updateCourse('c1', { title: 'Networks' });
  await api.deleteCourse('c1');
  await api.editAnnouncement('c1', 'a/1', { body: 'Room 4' });
  await api.deleteAnnouncement('c1', 'a1');
  await api.deleteAssignment('as1');
  await api.deleteGroup('as1', 'group-1');
  assert.deepEqual(calls.map((c) => [c.init.method, c.url]), [
    ['PATCH', '/api/courses/c1'],
    ['DELETE', '/api/courses/c1'],
    ['PATCH', '/api/courses/c1/announcements/a%2F1'],
    ['DELETE', '/api/courses/c1/announcements/a1'],
    ['DELETE', '/api/assignments/as1'],
    ['DELETE', '/api/assignments/as1/groups/group-1'],
  ]);
  assert.deepEqual(JSON.parse(calls[2].init.body), { body: 'Room 4' });
});

test('PEER-38: the invite notice goes to the server with only the person', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { ok: true } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.sendInviteNotice('group/1', 'u1');
  assert.deepEqual([calls[0].init.method, calls[0].url, JSON.parse(calls[0].init.body)], ['POST', '/api/groups/group%2F1/invite-notice', { uid: 'u1' }]);
});

test('PEER-41/42: who takes over is sent only when chosen; deleting your own account sends the typed word', async () => {
  const { fetchImpl, calls } = stubFetch({ body: {} });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.deleteLecturer('le1', { reason: 'Left' });
  await api.deleteLecturer('le1', { reason: 'Left', successorId: 'le2' });
  await api.removeLecturer('le1', { successorId: 'le2' });
  await api.handOverFormer('le0', { successorId: 'le2', reason: 'Left' });
  await api.deleteOwnAccount();
  assert.deepEqual(calls.map((c) => [c.init.method, c.url, c.init.body ? JSON.parse(c.init.body) : null]), [
    ['POST', '/api/college/lecturers/le1/delete', { reason: 'Left' }],
    ['POST', '/api/college/lecturers/le1/delete', { reason: 'Left', successorId: 'le2' }],
    ['DELETE', '/api/college/lecturers/le1', { successorId: 'le2' }],
    ['POST', '/api/college/former-lecturers/le0/hand-over', { successorId: 'le2', reason: 'Left' }],
    ['POST', '/api/account/delete', { confirm: 'DELETE' }],
  ]);
});

test('PEER-45: your name, a test notification and a two-step reset go to the server', async () => {
  const { fetchImpl, calls } = stubFetch({ body: {} });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.changeMyName('Pema');
  await api.sendTestNotification();
  await api.resetTwoStep('u/1', { reason: 'Lost phone' });
  assert.deepEqual(calls.map((c) => [c.init.method, c.url, JSON.parse(c.init.body)]), [
    ['PATCH', '/api/account/name', { name: 'Pema' }],
    ['POST', '/api/account/test-notification', {}],
    ['POST', '/api/billing/users/u%2F1/reset-two-step', { reason: 'Lost phone' }],
  ]);
});

test('pilot testing calls use the right paths, methods and bodies (PEER-52)', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { ok: true } });
  const api = createApi(createApiClient({ fetchImpl, getUser: () => user('tok') }));
  await api.getPilots();
  await api.startPilot({ name: 'CST' });
  await api.removePilot('p1', { reason: 'Finished' });
  await api.clearLegacyBilling({ reason: 'All tests' });
  await api.getCollegeStudents();
  await api.inviteStudent({ email: 's@x.bt', classId: null });
  await api.removeStudent('s1');
  assert.deepEqual(calls.map((c) => [c.init.method ?? 'GET', c.url]), [
    ['GET', '/api/billing/pilots'],
    ['POST', '/api/billing/pilots'],
    ['POST', '/api/billing/pilots/p1/remove'],
    ['POST', '/api/billing/legacy/clear'],
    ['GET', '/api/college/students'],
    ['POST', '/api/college/student-invites'],
    ['DELETE', '/api/college/students/s1'],
  ]);
  assert.deepEqual(JSON.parse(calls[2].init.body), { reason: 'Finished', everyone: false });
  assert.deepEqual(JSON.parse(calls[3].init.body), { confirm: 'DELETE', reason: 'All tests' });
});

test('PEER-67: the reset email request sends no token; the verify request does', async () => {
  const { fetchImpl, calls } = stubFetch({ body: { handled: true } });
  const api = createApi(createApiClient({ baseUrl: 'http://api', fetchImpl, getUser: () => user('tok') }));
  assert.deepEqual(await api.requestResetEmail('a@b.co', 'https://site/login'), { handled: true });
  assert.equal(calls[0].url, 'http://api/api/auth/password-reset');
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].init.body), { email: 'a@b.co', continueUrl: 'https://site/login' });
  await api.requestVerifyEmail();
  assert.equal(calls[1].url, 'http://api/api/auth/send-verification');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[1].init.body), {});
});
