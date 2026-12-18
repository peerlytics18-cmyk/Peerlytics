// PEER-54: anyone signed in sends feedback (with a limit), only super admins mark it handled,
// and it is deleted with the account or the pilot it came from.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { fakeFirestore } from '../jobs/deadlines/fakeFirestore.js';
import { FEEDBACK_LIMIT, createFeedbackRouter, deleteFeedback } from './routes.js';

const TOKENS = Object.fromEntries(
  [['stu', 'student', null], ['lec', 'lecturer', 'pil'], ['ca', 'collegeAdmin', 'pil'], ['boss', 'superAdmin', null], ['norole', null, null]]
    .map(([uid, role, collegeId]) => [uid, { uid, email: `${uid}@x.bt`, ...(role ? { role } : {}), ...(collegeId ? { collegeId } : {}) }])
);
let fs;
let server;
let base;
let clock = 0;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createFeedbackRouter({ getClients: () => ({ auth: fakeAuth({ tokens: TOKENS }), db: fs }), now: () => clock }));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  clock += FEEDBACK_LIMIT.windowMs;
  fs = fakeFirestore({
    'users/stu': { name: 'Pema', collegeId: null },
    'users/lec': { name: 'Dr Dorji', collegeId: 'pil' },
    'colleges/pil': { name: 'Pilot School', pilot: true },
  });
});

const send = async (method, path, token, body) => {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const feedback = () => [...fs.store.entries()].filter(([k]) => k.startsWith('feedback/'));

test('every role sends feedback, saved with who, where and which pilot', async () => {
  const res = await send('POST', '/feedback', 'lec', { kind: 'problem', message: 'The grading page is slow.', page: '/dashboard' });
  assert.equal(res.status, 201);
  const [[path, doc]] = feedback();
  assert.equal(path, `feedback/${res.body.id}`);
  assert.deepEqual(
    [doc.kind, doc.message, doc.page, doc.uid, doc.name, doc.email, doc.role, doc.collegeId, doc.collegeName, doc.pilot, doc.status],
    ['problem', 'The grading page is slow.', '/dashboard', 'lec', 'Dr Dorji', 'lec@x.bt', 'lecturer', 'pil', 'Pilot School', true, 'new']
  );
  for (const token of ['stu', 'ca', 'boss']) assert.equal((await send('POST', '/feedback', token, { kind: 'idea', message: 'Add dark mode.' })).status, 201, token);
  const stu = feedback().map(([, d]) => d).find((d) => d.uid === 'stu');
  assert.deepEqual([stu.collegeId, stu.pilot, stu.page], [null, false, null]);
});

test('feedback is checked: signed in with a role, a known kind, 5 to 2000 characters, a plain path', async () => {
  assert.equal((await send('POST', '/feedback', null, { kind: 'idea', message: 'Hello there' })).status, 401);
  assert.equal((await send('POST', '/feedback', 'norole', { kind: 'idea', message: 'Hello there' })).status, 403);
  for (const body of [
    { kind: 'spam', message: 'Hello there' },
    { kind: 'idea', message: 'Hi' },
    { kind: 'idea', message: 'x'.repeat(2001) },
    { kind: 'idea', message: 'Hello there', page: 'https://evil.example/x' },
    { kind: 'idea', message: 'Hello there', page: '/dashboard?ws=1' },
    { kind: 'idea', message: 'Hello there', uid: 'someone-else' },
  ]) {
    clock += FEEDBACK_LIMIT.windowMs; // refused tries count toward the limit too
    assert.equal((await send('POST', '/feedback', 'stu', body)).body.code, 'INVALID_BODY', JSON.stringify(body).slice(0, 60));
  }
  assert.equal(feedback().length, 0);
});

test('at most 5 an hour per person', async () => {
  for (let i = 0; i < FEEDBACK_LIMIT.max; i += 1) assert.equal((await send('POST', '/feedback', 'stu', { kind: 'other', message: `Note number ${i}` })).status, 201);
  assert.equal((await send('POST', '/feedback', 'stu', { kind: 'other', message: 'One more note' })).status, 429);
});

test('only a super admin marks feedback handled', async () => {
  const { body } = await send('POST', '/feedback', 'stu', { kind: 'idea', message: 'Add dark mode.' });
  for (const token of ['stu', 'lec', 'ca']) assert.equal((await send('PATCH', `/billing/feedback/${body.id}`, token, { status: 'done' })).status, 403, token);
  assert.equal((await send('PATCH', `/billing/feedback/${body.id}`, 'boss', { status: 'closed' })).body.code, 'INVALID_BODY');
  assert.equal((await send('PATCH', '/billing/feedback/nope', 'boss', { status: 'done' })).body.code, 'NOT_FOUND');
  assert.equal((await send('PATCH', `/billing/feedback/${body.id}`, 'boss', { status: 'done' })).status, 200);
  const [[, doc]] = feedback();
  assert.deepEqual([doc.status, doc.handledBy], ['done', 'boss']);
});

test('deleteFeedback removes one person\'s or one pilot\'s feedback only', async () => {
  fs.store.set('feedback/a', { uid: 'stu', collegeId: null });
  fs.store.set('feedback/b', { uid: 'lec', collegeId: 'pil' });
  fs.store.set('feedback/c', { uid: 'other', collegeId: 'elsewhere' });
  assert.equal(await deleteFeedback(fs, 'uid', 'stu'), 1);
  assert.equal(await deleteFeedback(fs, 'collegeId', 'pil'), 1);
  assert.deepEqual(feedback().map(([k]) => k), ['feedback/c']);
});
