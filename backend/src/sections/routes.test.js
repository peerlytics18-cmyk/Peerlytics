import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { fakeAuth } from '../auth/testFakes.js';
import { createSectionRouter } from './routes.js';
import { SectionError } from './store.js';

let server;
let base;
let calls;
let refuse;
const tokens = Object.fromEntries(
  [['stu', 'student'], ['lec', 'lecturer'], ['ca', 'collegeAdmin'], ['new', undefined]].map(([uid, role]) => [uid, { uid, role }])
);

before(async () => {
  const app = express();
  app.use(express.json());
  const record = (name) => async (...args) => {
    if (refuse) throw refuse;
    calls.push([name, ...args.map((a) => (a && a.uid ? a.uid : a))]);
    return { ok: name };
  };
  app.use('/api', createSectionRouter({
    getClients: () => ({ auth: fakeAuth({ tokens }), db: {} }),
    makeStore: () => ({ init: record('init'), create: record('create'), update: record('update'), remove: record('remove') }),
  }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/groups/g1/files/f1/sections`;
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

test('everyone needs a token and a role; only students change sections', async () => {
  assert.equal((await call('POST', '', null, { title: 'A' })).status, 401);
  assert.equal((await call('POST', '', 'new', { title: 'A' })).body.code, 'NO_ROLE');
  assert.equal((await call('POST', '', 'lec', { title: 'A' })).status, 403);
  assert.equal((await call('PATCH', '/s1', 'lec', { title: 'A' })).status, 403);
  assert.equal((await call('DELETE', '/s1', 'lec')).status, 403);
  assert.equal((await call('POST', '/init', 'ca')).status, 403);
  // A lecturer may start the list (the store checks they may read the workspace).
  assert.equal((await call('POST', '/init', 'lec')).status, 200);
  assert.deepEqual(calls, [['init', 'lec', 'g1', 'f1']]);
});

test('a new section: the title is tidied, the owner cannot be sent', async () => {
  const r = await call('POST', '', 'stu', { title: '  Method   and data ', parentId: 's1' });
  assert.equal(r.status, 201);
  assert.deepEqual(calls, [['create', 'stu', 'g1', 'f1', { title: 'Method and data', parentId: 's1' }]]);
  for (const body of [{}, { title: '   ' }, { title: 'x'.repeat(101) }, { title: 'A', ownerId: 'stu' }, { title: 'A', parentId: '../x' }]) {
    assert.equal((await call('POST', '', 'stu', body)).body.code, 'INVALID_BODY', JSON.stringify(body));
  }
  assert.equal(calls.length, 1);
});

test('changes are checked field by field', async () => {
  const good = [
    { title: 'Results' },
    { status: 'review' },
    { move: { parentId: null, index: 2 } },
    { ownerId: 'stu' },
    { ownerId: null },
    { editorIds: ['a', 'b'] },
  ];
  for (const body of good) assert.equal((await call('PATCH', '/s1', 'stu', body)).status, 200, JSON.stringify(body));
  const bad = [
    {},
    { status: 'finished' },
    { move: { index: 1 } },
    { move: { parentId: null, index: -1 } },
    { editorIds: Array.from({ length: 11 }, (_, i) => `u${i}`) },
    { order: 3 },
    { updatedBy: 'someone' },
  ];
  for (const body of bad) assert.equal((await call('PATCH', '/s1', 'stu', body)).body.code, 'INVALID_BODY', JSON.stringify(body));
  assert.equal(calls.length, good.length);
  assert.deepEqual(calls[0], ['update', 'stu', 'g1', 'f1', 's1', { title: 'Results' }]);
});

test('bad ids in the path are not found, and the store refusals keep their code', async () => {
  assert.equal((await call('PATCH', '/a%2Fb', 'stu', { title: 'A' })).status, 404);
  refuse = new SectionError(403, 'NOT_SECTION_OWNER');
  const r = await call('DELETE', '/s1', 'stu');
  assert.deepEqual([r.status, r.body.code], [403, 'NOT_SECTION_OWNER']);
  assert.match(r.body.error, /owner/);
  refuse = new SectionError(409, 'DOCUMENT_CLOSED');
  assert.equal((await call('POST', '', 'stu', { title: 'A' })).body.code, 'DOCUMENT_CLOSED');
});
