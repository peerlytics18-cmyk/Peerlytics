// Billing and college admin routes with a fake store: roles, validation and error mapping.
// The Firestore store itself runs against the emulator in billing.emulator.itest.js.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { fakeAuth, fakeDb } from '../auth/testFakes.js';
import { createBillingRouter } from './routes.js';
import { StoreError } from './store.js';

let clients;
let calls;
let failWith = null;
let server;
let baseUrl;

const fakeStore = new Proxy(
  {},
  {
    get: (_t, method) => async (...args) => {
      calls.push({ method, args });
      if (failWith) throw failWith;
      return { ok: true, method };
    },
  }
);

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createBillingRouter({ getClients: () => clients, makeStore: () => fakeStore }));
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

const TOKENS = {
  super: { uid: 'sa', email: 'sa@x.test', role: 'superAdmin', collegeId: null },
  college: { uid: 'ca', email: 'ca@cst.edu.bt', role: 'collegeAdmin', collegeId: 'cst' },
  orphan: { uid: 'ca2', email: 'ca2@x.test', role: 'collegeAdmin', collegeId: null },
  lecturer: { uid: 'le', email: 'le@cst.edu.bt', role: 'lecturer', collegeId: 'cst' },
  student: { uid: 'st', email: 'st@x.test', role: 'student', collegeId: null },
};

beforeEach(() => {
  calls = [];
  failWith = null;
  clients = { auth: fakeAuth({ tokens: TOKENS }), db: fakeDb({ 'users/sa': { name: 'Super' }, 'users/ca': { name: 'College' } }) };
});

async function call(method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = { text }; }
  return { status: res.status, body: parsed };
}

const PLAN = { name: 'Semester', pricePerStudent: 250, wordsPerStudent: 3_000, extraPer1000: 60, semesterStart: '2027-02-15', semesterEnd: '2027-06-30', maxStudents: null };
const PRICING = { pangramUsdPer1000Words: 0.5, openaiInputUsdPer1M: 0.25, openaiOutputUsdPer1M: 2, usdToNu: 86.5, rateOn: '2026-12-01', monthlyCapUsd: null };
const SUB = { collegeId: 'cst', planId: 'p1', seats: 120, startOn: '2027-02-15', endOn: '2027-06-30' };

const SUPER_ROUTES = [
  ['POST', '/api/billing/users/u1/reset-two-step', { reason: 'Lost their phone' }],
  ['PATCH', '/api/billing/colleges/cst', { name: 'CST', type: 'college', emailDomain: 'cst.edu.bt' }],
  ['POST', '/api/billing/colleges/cst/remove', { reason: 'Closed down' }],
  ['POST', '/api/billing/plans', PLAN],
  ['PUT', '/api/billing/plans/p1', { ...PLAN, pricePerStudent: 300 }],
  ['POST', '/api/billing/plans/p1/archive', { archived: true }],
  ['DELETE', '/api/billing/plans/p1', undefined],
  ['POST', '/api/billing/subscriptions', SUB],
  ['POST', '/api/billing/subscriptions/s1/renew', { startOn: '2027-07-01', endOn: '2027-12-15' }],
  ['POST', '/api/billing/subscriptions/s1/top-up', { words: 50_000 }],
  ['POST', '/api/billing/subscriptions/s1/seats', { seats: 20 }],
  ['POST', '/api/billing/subscriptions/s1/suspend', { reason: 'Payment bounced' }],
  ['POST', '/api/billing/subscriptions/s1/resume', { reason: 'Paid again' }],
  ['POST', '/api/billing/subscriptions/s1/cancel', { reason: 'Changed their mind' }],
  ['POST', '/api/billing/invoices/PL-2026-0001/pay', { amountNu: 30_000, paidOn: '2026-11-05', bankRef: 'jn84111520' }],
  ['POST', '/api/billing/invoices/PL-2026-0001/void', { reason: 'Wrong number of students' }],
  ['PUT', '/api/billing/settings', { accountName: 'Peerlytics', accountNumber: '200 123 456', bank: 'Bank of Bhutan', refundPolicy: 'Within 7 days.' }],
  ['POST', '/api/billing/colleges', { name: 'College of Science and Technology', emailDomain: 'cst.edu.bt' }],
  ['POST', '/api/billing/college-requests/u1/approve', {}],
  ['POST', '/api/billing/college-requests/u1/reject', { reason: 'Not an institution.' }],
  ['POST', '/api/billing/colleges/c1/admins', { email: 'head@cst.edu.bt', reason: 'Head of IT' }],
  ['POST', '/api/billing/users/u1/suspension', { suspended: true, reason: 'Left the college' }],
  ['PATCH', '/api/billing/users/u1', { name: 'Pema Choden' }],
  ['POST', '/api/billing/users/u1/delete', { reason: 'Duplicate account' }],
  ['GET', '/api/billing/pilots'],
  ['POST', '/api/billing/pilots', { name: 'Pilot College', email: 'head@x.bt', seats: 50, wordsPerStudent: 2_000, days: 30 }],
  ['POST', '/api/billing/pilots/p1/remove', { reason: 'Finished' }],
  ['POST', '/api/billing/legacy/clear', { confirm: 'DELETE', reason: 'All tests' }],
  ['POST', '/api/billing/subscriptions/s1/adjust', { words: -500, reason: 'Counted twice' }],
  ['PUT', '/api/billing/ai-pricing', PRICING],
  ['PUT', '/api/billing/ai-spend/2026-11/billed', { pangramUsd: 12.5, openaiUsd: 0.75 }],
];

const COLLEGE_ROUTES = [
  ['GET', '/api/college/overview'],
  ['GET', '/api/college/lecturers'],
  ['POST', '/api/college/invites', { email: 'new@cst.edu.bt' }],
  ['DELETE', '/api/college/invites/new@cst.edu.bt'],
  ['POST', '/api/college/invites/new@cst.edu.bt/resend'],
  ['GET', '/api/college/classes'],
  ['GET', '/api/college/students'],
  ['POST', '/api/college/student-invites', { email: 'stud@cst.edu.bt', classId: null }],
  ['POST', '/api/college/student-invites/batch', { students: [{ email: 'a@cst.edu.bt' }, { email: 'b@cst.edu.bt', classId: 'k1' }] }],
  ['DELETE', '/api/college/students/st-1'],
  ['GET', '/api/college/activity'],
  ['DELETE', '/api/college/lecturers/le-1'],
  ['PATCH', '/api/college/lecturers/le-1', { name: 'Karma Wangdi' }],
  ['POST', '/api/college/lecturers/le-1/delete', { reason: 'Left the college' }],
  ['POST', '/api/college/former-lecturers/le-0/hand-over', { reason: 'Lecturer left', successorId: 'le-1' }],
  ['GET', '/api/college/courses'],
  ['GET', '/api/college/usage'],
];

const REGISTRATION = { type: 'school', name: 'Yangchenphug HSS', emailDomain: '', position: 'Vice principal', lecturers: 40, students: 900 };

describe('PEER-54', () => {
  test('a CSV list: 1 to 100 valid rows, each with an email and maybe a class', async () => {
    const send = (students) => call('POST', '/api/college/student-invites/batch', { token: 'college', body: { students } });
    assert.equal((await send([])).body.code, 'INVALID_BODY');
    assert.equal((await send([{ email: 'not an email' }])).body.code, 'INVALID_BODY');
    assert.equal((await send([{ email: 'a@x.bt', name: 'extra' }])).body.code, 'INVALID_BODY');
    assert.equal((await send(Array.from({ length: 101 }, (_, i) => ({ email: `s${i}@x.bt` })))).body.code, 'INVALID_BODY');
    assert.equal((await send([{ email: 'A@X.bt', classId: 'k1' }])).status, 200);
    assert.deepEqual(calls.at(-1).args.slice(0, 2), ['cst', [{ email: 'a@x.bt', classId: 'k1' }]]);
  });

  test('the test email says when email is not set up (no SMTP in tests)', async () => {
    for (const token of ['college', 'lecturer', 'student']) assert.equal((await call('POST', '/api/billing/test-email', { token, body: {} })).status, 403);
    const res = await call('POST', '/api/billing/test-email', { token: 'super', body: {} });
    assert.deepEqual([res.status, res.body], [200, { sent: false, reason: 'NOT_CONFIGURED' }]);
  });

  test('PEER-66: the test email is the branded one, from the configured sender, and the answer names it', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => { calls.push(JSON.parse(init.body)); return { ok: true, json: async () => ({}) }; };
    const saved = { ...process.env };
    Object.assign(process.env, { BREVO_API_KEY: 'test-key', SMTP_FROM: 'Peerlytics <noreply@peerlytics.example>', CORS_ORIGIN: 'https://peerlytics.example' });
    try {
      const { createMailer } = await import('./mailer.js');
      const { testEmail } = await import('../email/templates.js');
      const mailer = createMailer(process.env, { fetchImpl });
      const mail = testEmail({ to: 'sa@x.bt', service: mailer.kind, sender: mailer.sender, site: 'https://peerlytics.example' });
      await mailer.send('sa@x.bt', mail.subject, mail.text, mail.html);
      assert.deepEqual(calls[0].sender, { name: 'Peerlytics', email: 'noreply@peerlytics.example' });
      assert.equal(calls[0].subject, 'Peerlytics – Test Email');
      assert.match(calls[0].htmlContent, /Your Email Service Is Working!/);
      assert.match(calls[0].textContent, /Sent from: Peerlytics <noreply@peerlytics\.example>/);
      assert.ok(!JSON.stringify(calls[0]).includes('test-key'));
    } finally {
      for (const k of ['BREVO_API_KEY', 'SMTP_FROM', 'CORS_ORIGIN']) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  });
});

describe('access', () => {
  test('PEER-73: students cannot buy a check, and college admins cannot pay or change billing', async () => {
    assert.equal((await call('GET', '/api/groups/g1/ai-check?fileId=f1', { token: 'student' })).status, 404);
    assert.equal((await call('POST', '/api/groups/g1/ai-check/payment', { token: 'student', body: {} })).status, 404);
    assert.equal((await call('POST', '/api/college/payments', { token: 'college', body: {} })).status, 404);
    assert.equal((await call('PUT', '/api/college/seats/le', { token: 'college' })).status, 404);
    assert.equal((await call('POST', '/api/billing/subscriptions', { token: 'college', body: SUB })).status, 403);
    assert.equal(calls.length, 0);
  });

  test('only a free account may ask to register an institution, and says nothing about its own status', async () => {
    const send = (token, body = REGISTRATION) => call('POST', '/api/college-requests', { token, body });
    assert.equal((await send(undefined)).status, 401);
    for (const token of ['super', 'college', 'lecturer']) assert.equal((await send(token)).status, 403, token);
    assert.equal((await send('student', { ...REGISTRATION, status: 'approved' })).body.code, 'INVALID_BODY');
    assert.equal((await send('student', { ...REGISTRATION, students: 0 })).body.code, 'INVALID_BODY');
    assert.equal((await send('student')).status, 201);
    const [{ method, args }] = calls;
    assert.deepEqual([method, args[0].uid, args[1]], ['requestCollege', 'st', { ...REGISTRATION, note: '' }]);
  });

  test('every route needs a token', async () => {
    for (const [method, path, body] of [...SUPER_ROUTES, ...COLLEGE_ROUTES]) {
      const r = await call(method, path, { body });
      assert.deepEqual([r.status, r.body.code], [401, 'NO_TOKEN'], path);
    }
    assert.equal(calls.length, 0);
  });

  test('super admin routes refuse every other role', async () => {
    for (const token of ['college', 'lecturer', 'student']) {
      for (const [method, path, body] of SUPER_ROUTES) {
        const r = await call(method, path, { token, body });
        assert.deepEqual([r.status, r.body.code], [403, 'FORBIDDEN'], `${token} ${path}`);
      }
    }
    assert.equal(calls.length, 0);
  });

  test('college routes refuse every other role, superAdmin included', async () => {
    for (const token of ['super', 'lecturer', 'student']) {
      for (const [method, path, body] of COLLEGE_ROUTES) {
        const r = await call(method, path, { token, body });
        assert.deepEqual([r.status, r.body.code], [403, 'FORBIDDEN'], `${token} ${path}`);
      }
    }
    assert.equal(calls.length, 0);
  });

  test('a collegeAdmin without a college gets 403 NO_COLLEGE', async () => {
    const r = await call('GET', '/api/college/overview', { token: 'orphan' });
    assert.deepEqual([r.status, r.body.code], [403, 'NO_COLLEGE']);
  });

  test('every super admin route reaches the store with the actor', async () => {
    for (const [method, path, body] of SUPER_ROUTES) {
      const r = await call(method, path, { token: 'super', body });
      assert.ok([200, 201].includes(r.status), `${path}: ${JSON.stringify(r.body)}`);
    }
    assert.equal(calls.length, SUPER_ROUTES.length);
    for (const c of calls.filter((x) => x.method !== 'pilots')) assert.deepEqual(c.args.at(-1).uid, 'sa');
    assert.equal(calls[0].args.at(-1).name, 'Super');
  });

  test('college routes use the college from the token, never from the request', async () => {
    for (const [method, path, body] of COLLEGE_ROUTES) {
      const r = await call(method, path, { token: 'college', body });
      assert.ok([200, 201].includes(r.status), `${path}: ${JSON.stringify(r.body)}`);
    }
    // Account actions take the college from the acting admin (their token), checked by the store.
    for (const c of calls) assert.equal(['editAccount', 'deleteAccount'].includes(c.method) ? c.args[2].collegeId : c.args[0], 'cst', c.method);
  });
});

describe('accounts (PEER-35)', () => {
  test('edit and delete reach the store with the account, the body and the acting admin', async () => {
    await call('PATCH', '/api/billing/users/u1', { token: 'super', body: { name: '  Pema Choden ' } });
    await call('POST', '/api/college/lecturers/le-1/delete', { token: 'college', body: { reason: 'Left the college' } });
    assert.deepEqual(
      calls.map(({ method, args }) => [method, args[0], args[1], args[2].uid, args[2].role, args[2].collegeId]),
      [
        ['editAccount', 'u1', { name: 'Pema Choden' }, 'sa', 'superAdmin', null],
        ['deleteAccount', 'le-1', { reason: 'Left the college' }, 'ca', 'collegeAdmin', 'cst'],
      ]
    );
  });

  test('a name must be real and a delete needs a reason', async () => {
    for (const body of [{}, { name: 'x' }, { name: 'Pema', role: 'superAdmin' }]) {
      const r = await call('PATCH', '/api/billing/users/u1', { token: 'super', body });
      assert.equal(r.body.code, 'INVALID_BODY', JSON.stringify(body));
    }
    assert.equal((await call('POST', '/api/college/lecturers/le-1/delete', { token: 'college', body: {} })).body.code, 'INVALID_BODY');
    assert.equal(calls.length, 0);
  });

  test('PEER-41: who takes over goes to the store; a hand-over needs a successor and a reason', async () => {
    await call('POST', '/api/billing/users/le-1/delete', { token: 'super', body: { reason: 'Left', successorId: 'le-2' } });
    await call('DELETE', '/api/college/lecturers/le-1', { token: 'college', body: { successorId: 'le-2' } });
    await call('POST', '/api/college/former-lecturers/le-0/hand-over', { token: 'college', body: { reason: 'Left', successorId: 'le-2' } });
    assert.deepEqual(
      calls.map(({ method, args }) => [method, ...args.slice(0, 3).map((a) => (a && typeof a === 'object' && 'uid' in a ? a.uid : a))]),
      [
        ['deleteAccount', 'le-1', { reason: 'Left', successorId: 'le-2' }, 'sa'],
        ['removeLecturer', 'cst', 'le-1', 'ca'],
        ['handOverFormer', 'cst', 'le-0', { reason: 'Left', successorId: 'le-2' }],
      ]
    );
    assert.deepEqual(calls[1].args[3], { successorId: 'le-2' });
    calls.length = 0;
    for (const body of [{ reason: 'Left' }, { successorId: 'le-2' }, { reason: 'Left', successorId: 'a/b' }, { reason: 'Left', successorId: 'le-2', extra: 1 }]) {
      assert.equal((await call('POST', '/api/college/former-lecturers/le-0/hand-over', { token: 'college', body })).body.code, 'INVALID_BODY', JSON.stringify(body));
    }
    assert.equal((await call('DELETE', '/api/college/lecturers/le-1', { token: 'college', body: { reason: 'x' } })).body.code, 'INVALID_BODY');
    assert.equal(calls.length, 0);
  });
});

describe('validation', () => {
  test('reasons are required for suspend, resume, cancel, void, appoint and suspending a user', async () => {
    const cases = [
      ['POST', '/api/billing/subscriptions/s1/suspend', {}],
      ['POST', '/api/billing/subscriptions/s1/resume', { reason: ' ' }],
      ['POST', '/api/billing/subscriptions/s1/cancel', {}],
      ['POST', '/api/billing/invoices/PL-2026-0001/void', {}],
      ['POST', '/api/billing/colleges/c1/admins', { email: 'head@cst.edu.bt' }],
      ['POST', '/api/billing/users/u1/suspension', { suspended: true }],
    ];
    for (const [method, path, body] of cases) {
      const r = await call(method, path, { token: 'super', body });
      assert.deepEqual([r.status, r.body.code], [400, 'INVALID_BODY'], path);
    }
    assert.equal(calls.length, 0);
  });

  test('bodies are strict and checked', async () => {
    const cases = [
      ['POST', '/api/billing/plans', { ...PLAN, pricePerStudent: -1 }],
      ['POST', '/api/billing/plans', { ...PLAN, extra: 1 }],
      ['POST', '/api/billing/plans', { ...PLAN, semesterEnd: null }], // both dates or neither
      ['POST', '/api/billing/plans', { ...PLAN, semesterEnd: '2027-01-01' }], // ends before it starts
      ['POST', '/api/billing/plans', { ...PLAN, wordsPerStudent: 50 }],
      ['POST', '/api/billing/subscriptions', { ...SUB, seats: 0 }],
      ['POST', '/api/billing/subscriptions', { ...SUB, endOn: '2027-01-01' }],
      ['POST', '/api/billing/subscriptions', { ...SUB, startOn: '2027-01-01', endOn: '2030-01-01' }], // over two years
      ['POST', '/api/billing/subscriptions', { ...SUB, status: 'active' }],
      ['POST', '/api/billing/subscriptions/s1/top-up', { words: 0 }],
      ['POST', '/api/billing/invoices/PL-2026-0001/pay', { amountNu: 30_000, paidOn: '5 Nov', bankRef: 'JN1234' }],
      ['POST', '/api/billing/invoices/PL-2026-0001/pay', { amountNu: 30_000, paidOn: '2026-11-05', bankRef: 'x' }],
      ['POST', '/api/billing/invoices/PL-2026-0001/pay', { amountNu: -1, paidOn: '2026-11-05', bankRef: 'JN1234' }],
      ['PUT', '/api/billing/settings', { accountName: 'A', graceDays: 7 }],
      ['POST', '/api/billing/colleges', { name: 'CST', emailDomain: 'not a domain' }],
    ];
    for (const [method, path, body] of cases) {
      const r = await call(method, path, { token: 'super', body });
      assert.deepEqual([r.status, r.body.code], [400, 'INVALID_BODY'], JSON.stringify(body));
    }
    assert.equal(calls.length, 0);
  });

  test('the college domain is normalized before the store sees it', async () => {
    await call('POST', '/api/billing/colleges', { token: 'super', body: { name: 'CST', emailDomain: ' @CST.edu.bt' } });
    assert.equal(calls[0].args[0].emailDomain, 'cst.edu.bt');
  });

  test('bad ids are 404', async () => {
    for (const path of ['/api/billing/subscriptions/a%20b/suspend', '/api/billing/invoices/INV-1/void', '/api/billing/invoices/PL-2026-1/void']) {
      const r = await call('POST', path, { token: 'super', body: { reason: 'A reason' } });
      assert.deepEqual([r.status, r.body.code], [404, 'NOT_FOUND'], path);
    }
  });

  test('PEER-73: the bank reference is upper-cased and the plan dates default to none', async () => {
    await call('POST', '/api/billing/invoices/PL-2026-0001/pay', { token: 'super', body: { amountNu: 1, paidOn: '2026-11-05', bankRef: ' jn-84111520 ' } });
    await call('POST', '/api/billing/plans', { token: 'super', body: { name: 'Plain', pricePerStudent: 100, wordsPerStudent: 1_000 } });
    assert.deepEqual(calls.map((c) => c.args.slice(0, 2)), [
      ['PL-2026-0001', { amountNu: 1, paidOn: '2026-11-05', bankRef: 'JN-84111520' }],
      [{ name: 'Plain', pricePerStudent: 100, wordsPerStudent: 1_000, extraPer1000: null, semesterStart: null, semesterEnd: null, maxStudents: null }, calls[1].args[1]],
    ]);
  });
});

describe('errors', () => {
  test('store errors keep their status and code', async () => {
    failWith = new StoreError(409, 'ALREADY_REVIEWED');
    const r = await call('POST', '/api/billing/invoices/PL-2026-0001/void', { token: 'super', body: { reason: 'Not needed' } });
    assert.deepEqual([r.status, r.body.code], [409, 'ALREADY_REVIEWED']);
  });

  test('503 when the Admin SDK is not configured', async () => {
    clients = null;
    const r = await call('GET', '/api/college/overview', { token: 'college' });
    assert.deepEqual([r.status, r.body.code], [503, 'AUTH_UNAVAILABLE']);
  });
});

describe('deleting your own account (PEER-42)', () => {
  const now = () => Math.floor(Date.now() / 1000);
  beforeEach(() => {
    clients.auth = fakeAuth({
      tokens: {
        ...TOKENS,
        freshStudent: { ...TOKENS.student, auth_time: now() - 30 },
        staleStudent: { ...TOKENS.student, auth_time: now() - 3600 },
        freshLecturer: { ...TOKENS.lecturer, auth_time: now() - 30 },
        freshAdmin: { ...TOKENS.college, auth_time: now() - 30 },
      },
    });
  });

  test('a student or lecturer who just typed their password reaches the store as themselves', async () => {
    for (const token of ['freshStudent', 'freshLecturer']) {
      const r = await call('POST', '/api/account/delete', { token, body: { confirm: 'DELETE' } });
      assert.equal(r.status, 200, token);
    }
    assert.deepEqual(calls.map((c) => [c.method, c.args[0].uid, c.args.length]), [['deleteOwnAccount', 'st', 1], ['deleteOwnAccount', 'le', 1]]);
  });

  test('an old sign-in, a missing word, or an admin is refused before the store', async () => {
    const stale = await call('POST', '/api/account/delete', { token: 'staleStudent', body: { confirm: 'DELETE' } });
    assert.deepEqual([stale.status, stale.body.code], [401, 'RECENT_SIGN_IN_REQUIRED']);
    assert.equal((await call('POST', '/api/account/delete', { token: 'student', body: { confirm: 'DELETE' } })).body.code, 'RECENT_SIGN_IN_REQUIRED', 'no auth_time');
    for (const body of [{}, { confirm: 'delete' }, { confirm: 'DELETE', uid: 'someone-else' }]) {
      assert.equal((await call('POST', '/api/account/delete', { token: 'freshStudent', body })).body.code, 'INVALID_BODY', JSON.stringify(body));
    }
    assert.equal((await call('POST', '/api/account/delete', { token: 'freshAdmin', body: { confirm: 'DELETE' } })).status, 403);
    assert.equal((await call('POST', '/api/account/delete', { body: { confirm: 'DELETE' } })).status, 401);
    assert.equal(calls.length, 0);
  });
});

describe('the college admin filters usage and activity (PEER-51)', () => {
  const get = (path) => call('GET', path, { token: 'college' });

  test('the range reaches the store with the college from the token', async () => {
    for (const path of ['/api/college/usage', '/api/college/usage?month=2026-08', '/api/college/usage?from=2026-01&to=2026-11', '/api/college/activity?from=2026-11-01&to=2026-11-01']) {
      assert.equal((await get(path)).status, 200, path);
    }
    const college = calls[0].args[0];
    assert.ok(college);
    assert.deepEqual(calls.map((c) => [c.method, c.args[0], c.args[1].from, c.args[1].to]), [
      ['usage', college, undefined, undefined],
      ['usage', college, '2026-08', '2026-08'],
      ['usage', college, '2026-01', '2026-11'],
      ['activity', college, '2026-11-01', '2026-11-01'],
    ]);
  });

  test('a wrong, reversed or too long range is refused before the store', async () => {
    for (const q of ['usage?from=2026-11', 'usage?from=2026-11&to=2026-10', 'usage?from=2025-01&to=2026-11', 'usage?month=2026-13', 'usage?collegeId=gcit', 'activity?from=2026-11-05&to=2026-11-04', 'activity?from=yesterday']) {
      const r = await get(`/api/college/${q}`);
      assert.deepEqual([r.status, r.body.code], [400, 'INVALID_BODY'], q);
    }
    assert.equal(calls.length, 0);
  });
});

test('pilots and old records: deleting needs the word and a reason; a pilot has limits (PEER-52, PEER-73)', async () => {
  const bad = [
    ['/api/billing/legacy/clear', { reason: 'All tests' }],
    ['/api/billing/legacy/clear', { confirm: 'delete', reason: 'All tests' }],
    ['/api/billing/legacy/clear', { confirm: 'DELETE' }],
    ['/api/billing/pilots/p1/remove', {}],
    ['/api/billing/pilots', { name: 'Pilot', email: 'head@x.bt', seats: 50, wordsPerStudent: 2_000, days: 400 }],
    ['/api/billing/pilots', { name: 'Pilot', email: 'head@x.bt', seats: 50, students: 50, aiPerMonth: 10, days: 30 }],
  ];
  for (const [path, body] of bad) {
    const r = await call('POST', path, { token: 'super', body });
    assert.deepEqual([r.status, r.body.code], [400, 'INVALID_BODY'], JSON.stringify(body));
  }
  assert.equal(calls.length, 0);
});

describe('AI costs (PEER-74)', () => {
  test('prices, the rate with its day and the cap are checked; billed amounts need a real month', async () => {
    const bad = async (method, path, body) => (await call(method, path, { token: 'super', body })).status;
    assert.equal(await bad('PUT', '/api/billing/ai-pricing', { ...PRICING, usdToNu: 0 }), 400);
    assert.equal(await bad('PUT', '/api/billing/ai-pricing', { ...PRICING, rateOn: '1 Dec' }), 400);
    assert.equal(await bad('PUT', '/api/billing/ai-pricing', { ...PRICING, pangramUsdPer1000Words: -1 }), 400);
    assert.equal(await bad('PUT', '/api/billing/ai-pricing', { ...PRICING, extra: 1 }), 400);
    assert.equal(await bad('PUT', '/api/billing/ai-spend/2026-13/billed', { pangramUsd: 1, openaiUsd: 1 }), 404);
    assert.equal(await bad('PUT', '/api/billing/ai-spend/2026-11/billed', { pangramUsd: '1', openaiUsd: 1 }), 400);
    assert.equal(await bad('POST', '/api/billing/subscriptions/s1/adjust', { words: 0, reason: 'Nothing' }), 400);
    assert.equal(await bad('POST', '/api/billing/subscriptions/s1/adjust', { words: 1.5, reason: 'Half' }), 400);
    assert.equal(await bad('POST', '/api/billing/subscriptions/s1/adjust', { words: 100 }), 400);
    assert.equal(calls.length, 0);
    const ok = await call('PUT', '/api/billing/ai-spend/2026-11/billed', { token: 'super', body: { pangramUsd: 3, openaiUsd: 0.5 } });
    assert.equal(ok.status, 200);
    assert.deepEqual(calls[0].args.slice(0, 2), ['2026-11', { pangramUsd: 3, openaiUsd: 0.5, note: '' }]);
  });

  test("a lecturer reads only their own words, at their own institution from the token", async () => {
    const res = await call('GET', '/api/lecturer/ai-words', { token: 'lecturer' });
    assert.equal(res.status, 200);
    assert.deepEqual(calls[0], { method: 'lecturerWords', args: [{ uid: 'le', collegeId: 'cst' }] });
    for (const token of ['student', 'college', 'super']) assert.equal((await call('GET', '/api/lecturer/ai-words', { token })).status, 403);
  });
});
