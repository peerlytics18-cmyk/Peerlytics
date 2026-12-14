import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Y from 'yjs';
import { BULK_CHARS, createAuthorRegistry, updateSummary } from './authors.js';

/** One change from a session with this client id, and the update it sends. */
function change(clientID, text) {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  const before = Y.encodeStateVector(doc);
  doc.getText('t').insert(0, text);
  return { update: Y.encodeStateAsUpdate(doc, before) };
}

function memoryStore(initial = {}) {
  const saved = new Map(Object.entries(initial));
  return {
    saved,
    fail: false,
    async load(name) {
      return saved.has(name) ? structuredClone(saved.get(name)) : null;
    },
    async save(name, clients) {
      if (this.fail) throw new Error('down');
      saved.set(name, { ...(saved.get(name) || {}), ...structuredClone(clients) });
    },
  };
}

test('an update says how many characters each session inserted and up to which clock', () => {
  const { update } = change(7, 'hello');
  assert.deepEqual([...updateSummary(update)], [[7, { chars: 5, end: 5 }]]);
});

test('sessions are credited to the account that sent them; large insertions are counted', async () => {
  let now = 1000;
  const store = memoryStore();
  const registry = createAuthorRegistry(store, { now: () => now });
  await registry.open('d');
  registry.record('d', 'pema', change(1, 'abc').update);
  now = 2000;
  registry.record('d', 'pema', change(1, 'x'.repeat(BULK_CHARS)).update);
  registry.record('d', 'dorji', change(2, 'hi').update);
  assert.deepEqual(await registry.read('d'), {
    1: { uid: 'pema', from: 1000, to: 2000, chars: 3 + BULK_CHARS, bulk: 1 },
    2: { uid: 'dorji', from: 2000, to: 2000, chars: 2, bulk: 0 },
  });
  registry.record('d', null, change(3, 'x').update); // no account: nothing recorded
  assert.equal((await registry.read('d'))[3], undefined);

  await registry.flush('d');
  assert.equal(store.saved.get('d')[1].uid, 'pema');
  registry.forget('d');
  assert.equal((await registry.read('d'))[2].uid, 'dorji'); // read back from storage
});

test('a session id another account already used is disputed, also after a restart', async () => {
  const store = memoryStore({ d: { 5: { uid: 'pema', from: 1, to: 1, chars: 3, bulk: 0 } } });
  const log = { info() {}, error() {} };
  const registry = createAuthorRegistry(store, { now: () => 9, log });
  await registry.open('d');
  registry.record('d', 'dorji', change(5, 'mine now').update);
  const entry = (await registry.read('d'))[5];
  assert.equal(entry.uid, 'pema');
  assert.equal(entry.disputed, true);
  assert.equal(entry.chars, 3);
});

test('the copy of old text is marked by clock and not counted as writing', async () => {
  const registry = createAuthorRegistry(memoryStore(), { now: () => 1 });
  await registry.open('d');
  const doc = new Y.Doc();
  doc.clientID = 4;
  const updates = [];
  doc.on('update', (u) => updates.push(u));
  doc.getText('t').insert(0, 'old text');
  doc.getText('t').insert(8, 'new');
  registry.record('d', 'sonam', updates[0], { seed: true });
  registry.record('d', 'sonam', updates[1]);
  assert.deepEqual((await registry.read('d'))[4], { uid: 'sonam', from: 1, to: 1, chars: 3, bulk: 0, seededBelow: 8 });
});

test('what could not be stored is stored the next time', async () => {
  const store = memoryStore();
  const registry = createAuthorRegistry(store, { now: () => 1 });
  await registry.open('d');
  registry.record('d', 'pema', change(1, 'a').update);
  store.fail = true;
  await assert.rejects(registry.flush('d'));
  store.fail = false;
  await registry.flush('d');
  assert.equal(store.saved.get('d')[1].uid, 'pema');
});
