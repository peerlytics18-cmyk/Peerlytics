import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { fakeFirestore } from '../jobs/deadlines/fakeFirestore.js';
import { createSubmissionRouter } from './routes.js';
import { SubmissionError } from './store.js';

let server;
let url;
let calls;
let refuse;
let clock = 0;
const tokens = Object.fromEntries(
  [['stu', 'student'], ['lec', 'lecturer'], ['ca', 'collegeAdmin'], ['sa', 'superAdmin'], ['new', undefined]].map(([uid, role]) => [uid, { uid, role, email: `${uid}@x.test` }])
);

before(async () => {
  const app = express();
  app.use(express.json());
  const run = (name) => async (user, groupId, ...rest) => {
    if (refuse) throw refuse;
    calls.push([name, user.uid, user.name, groupId, ...rest]);
    return { report: { id: 'r1' } };
  };
  app.use('/api', createSubmissionRouter({
    getClients: () => ({ auth: fakeAuth({ tokens }), db: fakeFirestore({ 'users/stu': { name: 'Pema' } }) }),
    createStore: () => ({ submit: run('submit'), recheck: run('recheck') }),
    now: () => clock,
  }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  url = `http://127.0.0.1:${server.address().port}/api/groups`;
});
after(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => { calls = []; refuse = null; clock += 120_000; });

async function post(token, path, body) {
  const res = await fetch(`${url}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = { text }; }
  return { status: res.status, body: parsed };
}

const FILE = { type: 'file', id: 'f1' };
const DOC = { fileId: 'f1' };

test('students submit and lecturers re-check, nobody else', async () => {
  assert.equal((await post(null, 'g1/submission', FILE)).status, 401);
  for (const who of ['new', 'lec', 'ca', 'sa']) assert.equal((await post(who, 'g1/submission', FILE)).status, 403, who);
  for (const who of ['new', 'stu', 'ca', 'sa']) assert.equal((await post(who, 'g1/recheck', { reportId: 'r1' })).status, 403, who);
  assert.deepEqual((await post('stu', 'g1/submission', FILE)).body, { report: { id: 'r1' } });
  assert.equal((await post('lec', 'g1/recheck', { reportId: 'r1' })).status, 200);
  assert.deepEqual(calls, [['submit', 'stu', 'Pema', 'g1', FILE], ['recheck', 'lec', 'lec', 'g1', 'r1']]);
});

test('the text, the report and the grade cannot be sent', async () => {
  for (const body of [{}, { type: 'file' }, { ...FILE, type: 'all' }, { ...FILE, id: '../x' }, { ...FILE, text: 'mine' }, { ...FILE, report: {} }, { ...FILE, grade: 10 }]) {
    assert.equal((await post('stu', 'g1/submission', body)).body.code, 'INVALID_BODY', JSON.stringify(body));
  }
  assert.equal(calls.length, 0);
});

test('PEER-73: there is no paid single check any more', async () => {
  assert.equal((await post('stu', 'g1/ai-check', DOC)).status, 404);
  assert.equal(calls.length, 0);
});

test('a refusal has its code and a message', async () => {
  refuse = new SubmissionError(403, 'FREE_WORKSPACE');
  const r = await post('stu', 'g1/submission', FILE);
  assert.deepEqual([r.status, r.body.code], [403, 'FREE_WORKSPACE']);
  assert.match(r.body.error, /lecturer's assignment/);
});

test('one user is limited to 10 tries a minute', async () => {
  const codes = [];
  for (let i = 0; i < 11; i += 1) codes.push((await post('stu', 'g1/submission', FILE)).status);
  assert.deepEqual([codes[9], codes[10]], [200, 429]);
});
