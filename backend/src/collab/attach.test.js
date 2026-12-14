import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { attachCollab } from './attach.js';

const quiet = () => {
  const lines = [];
  return { lines, log: (m) => lines.push(m), warn: (m) => lines.push(m) };
};

test('live editing stays off, with a reason, without credentials or when turned off', async () => {
  const server = http.createServer();
  let log = quiet();
  assert.equal(await attachCollab(server, { env: {}, getClients: () => null, log }), null);
  assert.match(log.lines[0], /FIREBASE_SERVICE_ACCOUNT/);

  log = quiet();
  assert.equal(await attachCollab(server, { env: { COLLAB_ENABLED: 'false' }, getClients: () => ({ auth: {}, db: {} }), log }), null);
  assert.match(log.lines[0], /COLLAB_ENABLED=false/);

  log = quiet();
  const missing = () => Promise.reject(new Error("Cannot find package '@hocuspocus/server'"));
  assert.equal(await attachCollab(server, { env: {}, getClients: () => ({ auth: {}, db: {} }), load: missing, log }), null);
  assert.match(log.lines[0], /npm ci --prefix collab/);
  assert.equal(server.listenerCount('upgrade'), 0);
});

test('with credentials it serves /collab on the API server and can be stopped', async () => {
  const server = http.createServer();
  const log = quiet();
  const collab = await attachCollab(server, {
    env: { COLLAB_DEBOUNCE_MS: '100' },
    getClients: () => ({ auth: { verifyIdToken: async () => ({ uid: 'u' }) }, db: { collection: () => ({}) } }),
    log,
  });
  assert.ok(collab);
  assert.equal(server.listenerCount('upgrade'), 1);
  assert.match(log.lines.at(-1), /Live editing at \/collab/);
  await collab.destroy();
  assert.equal(server.listenerCount('upgrade'), 0);
});
