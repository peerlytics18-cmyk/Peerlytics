import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { createCommentRouter } from './routes.js';
import { CommentError } from './store.js';

let server;
let base;
let calls;
let refuse;
const tokens = Object.fromEntries([['stu', 'student'], ['lec', 'lecturer'], ['ca', 'collegeAdmin'], ['new', undefined]].map(([uid, role]) => [uid, { uid, role }]));
const quote = { exact: 'rain', prefix: 'the ', suffix: ' falls' };

before(async () => {
  const app = express();
  app.use(express.json());
  const record = (name) => async (...args) => {
    if (refuse) throw refuse;
    calls.push([name, ...args.map((a) => a?.uid ?? a)]);
    return { id: 'c1' };
  };
  app.use('/api', createCommentRouter({
    getClients: () => ({ auth: fakeAuth({ tokens }), db: {} }),
    makeStore: () => ({ create: record('create'), update: record('update'), remove: record('remove') }),
  }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/groups/g1/files/f1/comments`;
});
after(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => { calls = []; refuse = null; });

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
}

test('only students comment', async () => {
  const body = { quote, text: 'Hi' };
  assert.equal((await call('POST', '', null, body)).status, 401);
  for (const who of ['lec', 'ca', 'new']) assert.equal((await call('POST', '', who, body)).status, 403);
  assert.equal((await call('DELETE', '/c1', 'lec')).status, 403);
  assert.deepEqual(calls, []);
});

test('a comment is on some words or answers a comment, never both, and can\'t name its author', async () => {
  assert.equal((await call('POST', '', 'stu', { quote, sectionId: 's1', text: '  Why?  ', mentions: ['b'] })).status, 201);
  assert.equal((await call('POST', '', 'stu', { parentId: 'c1', text: 'Because' })).status, 201);
  assert.deepEqual(calls, [
    ['create', 'stu', 'g1', 'f1', { quote, sectionId: 's1', text: 'Why?', mentions: ['b'] }],
    ['create', 'stu', 'g1', 'f1', { parentId: 'c1', text: 'Because' }],
  ]);
  const bad = [
    { text: 'x' }, { quote, text: '  ' }, { quote, text: 'x'.repeat(2001) }, { quote, parentId: 'c1', text: 'x' }, { quote, text: 'x', by: 'b' },
    { parentId: 'c1', sectionId: 's1', text: 'x' }, { quote: { exact: '', prefix: '', suffix: '' }, text: 'x' }, { quote, text: 'x', mentions: Array(21).fill('a') }, { parentId: '../x', text: 'x' },
  ];
  for (const body of bad) assert.equal((await call('POST', '', 'stu', body)).body.code, 'INVALID_BODY', JSON.stringify(body));
});

test('changes, deletes and refusals', async () => {
  assert.equal((await call('PATCH', '/c1', 'stu', { resolved: true })).status, 200);
  assert.equal((await call('PATCH', '/c1', 'stu', {})).body.code, 'INVALID_BODY');
  assert.equal((await call('DELETE', '/c1', 'stu')).status, 200);
  refuse = new CommentError(403, 'NOT_COMMENT_AUTHOR');
  const r = await call('DELETE', '/c1', 'stu');
  assert.deepEqual([r.status, r.body.code], [403, 'NOT_COMMENT_AUTHOR']);
  assert.match(JSON.stringify(r.body), /Only the person who wrote/);
});
