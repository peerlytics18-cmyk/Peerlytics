// The real Hocuspocus server with real providers over WebSockets. Firebase is replaced by
// fakes (verifyToken / loadGroup / loadFile) and storage is in memory.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import http from 'node:http';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { documentName } from './access.js';
import { createCollabServer, FIELD } from './server.js';
import { createMemoryStorage } from './storage.js';
import { createCollabMetrics } from './metrics.js';
import { Registry } from 'prom-client';

const TOKENS = {
  'tok-a': { uid: 'stu-a', role: 'student' },
  'tok-b': { uid: 'stu-b', role: 'student' },
  'tok-out': { uid: 'outsider', role: 'student' },
  'tok-lec': { uid: 'lec', role: 'lecturer' },
};
const DOC = documentName('g1', 'f1');

let world;
const open = [];

function makeWorld({ group = {}, file = {}, sections = {}, storage = createMemoryStorage() } = {}) {
  return {
    storage,
    sections, // sectionId -> Firestore data
    watchers: new Map(), // sectionId -> Set of onData
    group: { memberIds: ['stu-a', 'stu-b'], lecturerIds: ['lec'], submittedToLecturers: [], ...group },
    file: { name: 'Report', submitted: false, ...file },
  };
}

async function start(w, { attachTo = null } = {}) {
  world = w;
  const server = createCollabServer({
    verifyToken: async (token) => {
      if (!TOKENS[token]) throw new Error('bad token');
      return TOKENS[token];
    },
    loadGroup: async (id) => (id === 'g1' ? world.group : null),
    loadFile: async (gid, fid) => (gid === 'g1' && fid === 'f1' ? world.file : null),
    loadSection: async (gid, fid, sid) => (gid === 'g1' && fid === 'f1' ? world.sections[sid] ?? null : null),
    hasSections: async () => Object.keys(world.sections).length > 0,
    watchSection: (gid, fid, sid, onData) => {
      if (!world.watchers.has(sid)) world.watchers.set(sid, new Set());
      world.watchers.get(sid).add(onData);
      return () => world.watchers.get(sid).delete(onData);
    },
    storage: w.storage,
    port: 0,
    address: '127.0.0.1',
    debounce: 50,
    timeout: 1000,
    log: { info() {}, error() {} },
    metrics: createCollabMetrics({ registry: new Registry() }),
  });
  if (attachTo) server.attach(attachTo);
  else await server.listen();
  open.push(server);
  return server;
}

function connect(server, token, { name = DOC, onStateless, url = null } = {}) {
  const document = new Y.Doc();
  // An explicit socket: provider.destroy() doesn't close one the provider made itself.
  const websocketProvider = new HocuspocusProviderWebsocket({
    url: url || `ws://127.0.0.1:${server.port}`,
    WebSocketPolyfill: WebSocket,
  });
  const provider = new HocuspocusProvider({
    websocketProvider,
    name,
    document,
    token,
    ...(onStateless ? { onStateless: ({ payload }) => onStateless(payload) } : {}),
  });
  const close = () => {
    provider.destroy();
    websocketProvider.destroy();
  };
  open.push({ close });
  const ready = new Promise((resolve, reject) => {
    provider.on('synced', () => resolve(provider));
    provider.on('authenticationFailed', ({ reason }) => reject(new Error(reason)));
  });
  return { document, provider, ready, close };
}

const paragraphText = (doc) => {
  const fragment = doc.getXmlFragment(FIELD);
  return fragment.length ? fragment.get(0).get(0).toString() : '';
};

async function until(check, ms = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** until() for a check that has to wait for something: resolves with its first truthy answer. */
async function asyncUntil(check, ms = 3000) {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

afterEach(async () => {
  while (open.length) {
    const item = open.pop();
    if (item.close) item.close();
    else await item.destroy();
  }
});

test('/health answers 200; other paths 404', async () => {
  const server = await start(makeWorld());
  const health = await fetch(`http://127.0.0.1:${server.port}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, service: 'peerlytics-collab' });
  assert.equal((await fetch(`http://127.0.0.1:${server.port}/anything`)).status, 404);
});

test('two students typing in the same sentence lose nothing, and the result is stored', async () => {
  const w = makeWorld();
  const server = await start(w);
  const a = connect(server, 'tok-a');
  const b = connect(server, 'tok-b');
  await Promise.all([a.ready, b.ready]);

  // A writes the sentence; both see it.
  a.document.transact(() => {
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('The river runs  today.')]);
    a.document.getXmlFragment(FIELD).insert(0, [p]);
  });
  await until(() => paragraphText(b.document) === 'The river runs  today.');

  // Both type into the same gap at the same time, one character at a time, without
  // waiting for each other. Each keeps a cursor right after its own last character, as
  // the editor does (a Yjs relative position), so remote text doesn't move it.
  const textOf = (doc) => doc.getXmlFragment(FIELD).get(0).get(0);
  const at = 'The river runs '.length;
  const typist = (doc) => {
    let cursor = null;
    return (ch) => {
      const text = textOf(doc);
      const index = cursor ? Y.createAbsolutePositionFromRelativePosition(cursor, doc).index : at;
      text.insert(index, ch);
      cursor = Y.createRelativePositionFromTypeIndex(text, index + 1, -1);
    };
  };
  const wordA = 'fast';
  const wordB = 'deep';
  const typeA = typist(a.document);
  const typeB = typist(b.document);
  for (let i = 0; i < 4; i += 1) {
    typeA(wordA[i]);
    typeB(wordB[i]);
    await new Promise((r) => setImmediate(r));
  }

  await until(() => paragraphText(a.document) === paragraphText(b.document) && paragraphText(a.document).length === 30);
  const final = paragraphText(a.document);
  assert.ok(final.includes(wordA), final);
  assert.ok(final.includes(wordB), final);
  assert.ok(final.startsWith('The river runs ') && final.endsWith(' today.'), final);

  // Stored for the next session, and a new connection after a restart gets it back.
  await until(() => {
    const stored = w.storage.docs.get(DOC);
    if (!stored) return false;
    const copy = new Y.Doc();
    Y.applyUpdate(copy, stored);
    return paragraphText(copy) === final;
  });
  for (const client of [a, b]) {
    client.close();
    open.splice(open.findIndex((item) => item.close === client.close), 1);
  }
  await server.destroy();
  open.splice(open.indexOf(server), 1);
  const restarted = await start(w);
  const c = connect(restarted, 'tok-a');
  await c.ready;
  assert.equal(paragraphText(c.document), final);
});

test('refused: bad token, outsider, lecturer before submission, unknown document', async () => {
  const server = await start(makeWorld());
  await assert.rejects(connect(server, 'tok-forged').ready, /TOKEN_INVALID|permission/i);
  await assert.rejects(connect(server, 'tok-out').ready, /NOT_A_MEMBER|permission/i);
  await assert.rejects(connect(server, 'tok-lec').ready, /NOT_SUBMITTED|permission/i);
  await assert.rejects(connect(server, 'tok-a', { name: 'group:g1:file:nope' }).ready, /NO_FILE|permission/i);
  await assert.rejects(connect(server, 'tok-a', { name: 'somewhere/else' }).ready, /BAD_DOCUMENT|permission/i);
});

test('after submission a lecturer reads live but cannot change anything', async () => {
  const server = await start(makeWorld({ group: { submittedToLecturers: ['lec'] } }));
  const student = connect(server, 'tok-a');
  await student.ready;
  student.document.getXmlFragment(FIELD).insert(0, [new Y.XmlElement('paragraph')]);
  student.document.getXmlFragment(FIELD).get(0).insert(0, [new Y.XmlText('Student text')]);

  const lec = connect(server, 'tok-lec');
  await lec.ready;
  await until(() => paragraphText(lec.document) === 'Student text');

  lec.document.getXmlFragment(FIELD).get(0).get(0).insert(0, 'LECTURER ');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(paragraphText(student.document), 'Student text');
});

test('a submitted file or a locked workspace is read-only for students too', async () => {
  for (const w of [makeWorld({ file: { submitted: true } }), makeWorld({ group: { locked: true } })]) {
    const server = await start(w);
    const a = connect(server, 'tok-a');
    const b = connect(server, 'tok-b');
    await Promise.all([a.ready, b.ready]);
    a.document.getXmlFragment(FIELD).insert(0, [new Y.XmlElement('paragraph')]);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(b.document.getXmlFragment(FIELD).length, 0);
    await server.destroy();
    open.splice(open.indexOf(server), 1);
  }
});

test('an open session stops writing at the deadline, and an extension given meanwhile counts', async () => {
  const at = (ms) => ({ toMillis: () => ms });
  const addTo = (c) => c.document.getXmlFragment(FIELD).insert(0, [new Y.XmlElement('paragraph')]);
  for (const extended of [false, true]) {
    const server = await start(makeWorld({ group: { deadlineAt: at(Date.now() + 600) } }));
    const a = connect(server, 'tok-a');
    const b = connect(server, 'tok-b');
    await Promise.all([a.ready, b.ready]);
    addTo(a);
    await until(() => b.document.getXmlFragment(FIELD).length === 1);
    if (extended) world.group.deadlineAt = at(Date.now() + 60_000);
    await new Promise((r) => setTimeout(r, 900));
    addTo(a);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(b.document.getXmlFragment(FIELD).length, extended ? 2 : 1);
    await server.destroy();
    open.splice(open.indexOf(server), 1);
  }
});

test('an empty document asks exactly one writer to seed it from the old Firestore text', async () => {
  const server = await start(makeWorld());
  const seen = { a: 0, b: 0 };
  const a = connect(server, 'tok-a', { onStateless: () => (seen.a += 1) });
  await a.ready;
  const b = connect(server, 'tok-b', { onStateless: () => (seen.b += 1) });
  await b.ready;
  await until(() => seen.a === 1);
  assert.equal(seen.b, 0);

  // A leaves without seeding: B is asked instead.
  a.close();
  await until(() => seen.b === 1);
});

test('edits made offline merge with everyone else\'s when the connection comes back (step 3.2)', async () => {
  const server = await start(makeWorld());
  const a = connect(server, 'tok-a');
  const b = connect(server, 'tok-b');
  await Promise.all([a.ready, b.ready]);
  a.document.transact(() => {
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Shared start.')]);
    a.document.getXmlFragment(FIELD).insert(0, [p]);
  });
  await until(() => paragraphText(b.document) === 'Shared start.');

  // A goes offline and keeps writing; B writes at the same time.
  a.provider.disconnect();
  const textOf = (doc) => doc.getXmlFragment(FIELD).get(0).get(0);
  textOf(a.document).insert(textOf(a.document).length, ' Written offline.');
  textOf(b.document).insert(0, 'Online: ');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(paragraphText(b.document), 'Online: Shared start.');

  await a.provider.connect();
  const merged = 'Online: Shared start. Written offline.';
  await until(() => paragraphText(a.document) === merged && paragraphText(b.document) === merged);
});

test('/metrics reports connections, refusals and open documents', async () => {
  const server = await start(makeWorld());
  const a = connect(server, 'tok-a');
  await a.ready;
  await assert.rejects(connect(server, 'tok-out').ready);
  const res = await fetch(`http://127.0.0.1:${server.port}/metrics`);
  const body = await res.text();
  assert.equal(res.status, 200);
  assert.match(body, /collab_connections_total\{app="peerlytics-collab"\} 1/);
  assert.match(body, /collab_active_connections\{app="peerlytics-collab"\} 1/);
  assert.match(body, /collab_open_documents\{app="peerlytics-collab"\} 1/);
  assert.match(body, /collab_auth_refused_total\{reason="NOT_A_MEMBER",app="peerlytics-collab"\} 1/);
});

// ---- Sections (PEER-32) ----

const SECTION = (id) => documentName('g1', 'f1', id);
const addParagraph = (doc, text) =>
  doc.transact(() => {
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText(text)]);
    doc.getXmlFragment(FIELD).push([p]);
  });
const texts = (doc) => doc.getXmlFragment(FIELD).toArray().map((p) => p.get(0).toString());
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));
/** Change a section in "Firestore" and tell the server, as onSnapshot does. */
function setSection(id, data) {
  world.sections[id] = data;
  for (const fn of world.watchers.get(id) || []) fn(data);
}

test('an owned section takes writing only from its owner; the others read it live', async () => {
  const server = await start(makeWorld({ sections: { s1: { ownerId: 'stu-a', editorIds: [] } } }));
  const a = connect(server, 'tok-a', { name: SECTION('s1') });
  const b = connect(server, 'tok-b', { name: SECTION('s1') });
  await Promise.all([a.ready, b.ready]);

  addParagraph(a.document, 'Written by A');
  await until(() => texts(b.document).length === 1);
  addParagraph(b.document, 'B tries to write here');
  await pause();
  assert.deepEqual(texts(a.document), ['Written by A']);
});

test('a section nobody owns takes writing from every member', async () => {
  const server = await start(makeWorld({ sections: { s1: { ownerId: null } } }));
  const a = connect(server, 'tok-a', { name: SECTION('s1') });
  const b = connect(server, 'tok-b', { name: SECTION('s1') });
  await Promise.all([a.ready, b.ready]);
  addParagraph(b.document, 'B writes');
  await until(() => texts(a.document).length === 1);
});

test('handing a section over takes effect on open connections at once', async () => {
  const server = await start(makeWorld({ sections: { s1: { ownerId: 'stu-a' } } }));
  const a = connect(server, 'tok-a', { name: SECTION('s1') });
  const b = connect(server, 'tok-b', { name: SECTION('s1') });
  await Promise.all([a.ready, b.ready]);

  setSection('s1', { ownerId: 'stu-b' });
  addParagraph(a.document, 'A after the handover');
  await pause();
  assert.deepEqual(texts(b.document), []);
  addParagraph(b.document, 'B is the owner now');
  await until(() => texts(a.document).includes('B is the owner now'));

  // Adding A as an editor opens it again. A's refused paragraph is in A's copy, and Yjs
  // ties every later change of that copy to it, so the editor opens a fresh copy whenever
  // its write access changes (src/collab/useSectionDocs.js). The server keeps the rest out.
  setSection('s1', { ownerId: 'stu-b', editorIds: ['stu-a'] });
  a.close();
  const again = connect(server, 'tok-a', { name: SECTION('s1') });
  await again.ready;
  assert.deepEqual(texts(again.document), ['B is the owner now']);
  addParagraph(again.document, 'A as an editor');
  await until(() => texts(b.document).includes('A as an editor'));
  setSection('s1', null);
  addParagraph(b.document, 'after delete');
  await pause();
  assert.equal(texts(again.document).includes('after delete'), false);
});

test('the deadline still closes a section, even for its owner after a handover', async () => {
  const at = (ms) => ({ toMillis: () => ms });
  const server = await start(makeWorld({ group: { deadlineAt: at(Date.now() + 500) }, sections: { s1: { ownerId: 'stu-b' } } }));
  const a = connect(server, 'tok-a', { name: SECTION('s1') });
  const b = connect(server, 'tok-b', { name: SECTION('s1') });
  await Promise.all([a.ready, b.ready]);
  await pause(800);
  setSection('s1', { ownerId: 'stu-a' });
  addParagraph(a.document, 'too late');
  await pause();
  assert.deepEqual(texts(b.document), []);
});

test('a section that does not exist is refused', async () => {
  const server = await start(makeWorld({ sections: { s1: { ownerId: null } } }));
  await assert.rejects(connect(server, 'tok-a', { name: SECTION('gone') }).ready, /NO_SECTION|permission/i);
  await assert.rejects(connect(server, 'tok-out', { name: SECTION('s1') }).ready, /NOT_A_MEMBER|permission/i);
});

test('sections start with the text their tab had in the whole-file document, copied once', async () => {
  const w = makeWorld({ sections: { default: { ownerId: null }, t2: { ownerId: null }, t3: { ownerId: null } } });
  const old = new Y.Doc();
  const put = (fragment, text) => {
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText(text)]);
    old.getXmlFragment(fragment).push([p]);
  };
  put('default', 'Introduction text');
  put('tab:t2', 'Method text');
  w.storage.docs.set(documentName('g1', 'f1'), Y.encodeStateAsUpdate(old));

  const server = await start(w);
  let seeds = 0;
  const first = connect(server, 'tok-a', { name: SECTION('default'), onStateless: () => (seeds += 1) });
  const second = connect(server, 'tok-a', { name: SECTION('t2'), onStateless: () => (seeds += 1) });
  const third = connect(server, 'tok-a', { name: SECTION('t3'), onStateless: () => (seeds += 1) });
  await Promise.all([first.ready, second.ready, third.ready]);
  assert.deepEqual(texts(first.document), ['Introduction text']);
  assert.deepEqual(texts(second.document), ['Method text']);
  assert.deepEqual(texts(third.document), []);
  // Stored straight away, and nobody is asked to seed the old HTML on top.
  assert.ok(w.storage.docs.get(SECTION('t2')));
  await pause();
  assert.equal(seeds, 0);
});

test('without any live text yet, only the first section is seeded from the old HTML', async () => {
  const server = await start(makeWorld({ sections: { default: { ownerId: null }, t2: { ownerId: null } } }));
  const seen = { first: 0, other: 0 };
  const first = connect(server, 'tok-a', { name: SECTION('default'), onStateless: () => (seen.first += 1) });
  const other = connect(server, 'tok-a', { name: SECTION('t2'), onStateless: () => (seen.other += 1) });
  await Promise.all([first.ready, other.ready]);
  await until(() => seen.first === 1);
  await pause();
  assert.equal(seen.other, 0);
});

test('once a file has sections, its whole-file document is read-only', async () => {
  const server = await start(makeWorld({ sections: { default: { ownerId: null } } }));
  const a = connect(server, 'tok-a');
  const b = connect(server, 'tok-b');
  await Promise.all([a.ready, b.ready]);
  addParagraph(a.document, 'old document');
  await pause();
  assert.deepEqual(texts(b.document), []);
});

// ---- Inside the API (PEER-33) ----

test('live editing runs inside another HTTP server at /collab, next to its own routes', async () => {
  const api = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  const base = `127.0.0.1:${api.address().port}`;
  open.push({ close: () => api.close() });
  await start(makeWorld(), { attachTo: api });

  // The API's own routes still answer.
  assert.equal((await fetch(`http://${base}/api/health`)).status, 200);

  const a = connect(null, 'tok-a', { url: `ws://${base}/collab` });
  const b = connect(null, 'tok-b', { url: `ws://${base}/collab` });
  await Promise.all([a.ready, b.ready]);
  addParagraph(a.document, 'Through the API');
  await until(() => texts(b.document).includes('Through the API'));

  // The same checks: an outsider is refused.
  await assert.rejects(connect(null, 'tok-out', { url: `ws://${base}/collab` }).ready, /NOT_A_MEMBER|permission/i);

  // Any other WebSocket path is closed straight away.
  const stray = new WebSocket(`ws://${base}/elsewhere`);
  await new Promise((resolve) => {
    stray.on('error', resolve);
    stray.on('close', resolve);
  });
  assert.notEqual(stray.readyState, WebSocket.OPEN);
});

// ---- Handing in (PEER-34): the API freezes a file while it reads and submits it.

test('a frozen file takes no edits, also from people who join while it is frozen', async () => {
  const server = await start(makeWorld({ sections: { s1: { ownerId: null } } }));
  const a = connect(server, 'tok-a', { name: SECTION('s1') });
  const b = connect(server, 'tok-b', { name: SECTION('s1') });
  await Promise.all([a.ready, b.ready]);
  addParagraph(a.document, 'Before');
  await until(() => texts(b.document).length === 1);

  const hold = server.freezeFile('g1', 'f1');
  addParagraph(a.document, 'A during the freeze');
  const late = connect(server, 'tok-b', { name: SECTION('s1') });
  await late.ready;
  addParagraph(late.document, 'Joined during the freeze');
  await pause();
  assert.deepEqual(texts(b.document), ['Before']);
  // What the API reads is the text everyone saw, straight from memory.
  const read = new Y.Doc();
  Y.applyUpdate(read, await server.readDocument(SECTION('s1')));
  assert.deepEqual(texts(read), ['Before']);
  hold.seal();
});

test('a refused hand-in gives access back, and edits made meanwhile still arrive', async () => {
  const server = await start(makeWorld({ sections: { s1: { ownerId: 'stu-a' } } }));
  const a = connect(server, 'tok-a', { name: SECTION('s1') });
  const b = connect(server, 'tok-b', { name: SECTION('s1') });
  await Promise.all([a.ready, b.ready]);

  const hold = server.freezeFile('g1', 'f1');
  addParagraph(a.document, 'Typed while frozen');
  await pause();
  assert.deepEqual(texts(b.document), []);
  hold.thaw();
  // A's refused edit comes through after the thaw, and A's next edit isn't stuck behind it.
  await until(() => texts(b.document).length === 1);
  addParagraph(a.document, 'After');
  await until(() => texts(b.document).length === 2);
  // B still isn't the owner: the thaw gives back each person's own access, not more.
  addParagraph(b.document, 'B tries');
  await pause();
  assert.deepEqual(texts(a.document), ['Typed while frozen', 'After']);
});

test('a sealed file stays read-only, even if the section is handed over later', async () => {
  const w = makeWorld({ sections: { s1: { ownerId: 'stu-a' } } });
  const server = await start(w);
  const a = connect(server, 'tok-a', { name: SECTION('s1') });
  const b = connect(server, 'tok-b', { name: SECTION('s1') });
  await Promise.all([a.ready, b.ready]);
  server.freezeFile('g1', 'f1').seal();
  for (const onData of w.watchers.get('s1')) onData({ ownerId: 'stu-b' });
  addParagraph(a.document, 'A');
  addParagraph(b.document, 'B');
  await pause();
  assert.deepEqual(texts(a.document), ['A']);
  assert.deepEqual(texts(b.document), ['B']);
});

test('readDocument falls back to storage for a document nobody has open', async () => {
  const storage = createMemoryStorage();
  const stored = new Y.Doc();
  addParagraph(stored, 'Stored text');
  await storage.store(SECTION('s9'), Y.encodeStateAsUpdate(stored));
  const server = await start(makeWorld({ storage }));
  const read = new Y.Doc();
  Y.applyUpdate(read, await server.readDocument(SECTION('s9')));
  assert.deepEqual(texts(read), ['Stored text']);
  assert.equal(await server.readDocument(SECTION('nothing')), null);
});

// ——— PEER-40: who wrote with which editor session ———

const writeParagraph = (doc, text) =>
  doc.transact(() => {
    const p = new Y.XmlElement('paragraph');
    doc.getXmlFragment(FIELD).insert(doc.getXmlFragment(FIELD).length, [p]);
    p.insert(0, [new Y.XmlText(text)]);
  });

/** A world whose document already has stored text, so nobody is asked to copy old text in. */
function storedWorld() {
  const w = makeWorld();
  const start = new Y.Doc();
  start.clientID = 1;
  writeParagraph(start, '');
  w.storage.docs.set(DOC, Y.encodeStateAsUpdate(start));
  return w;
}

test('each editor session is credited to the account that sent its changes, and stored', async () => {
  const w = storedWorld();
  const server = await start(w);
  const a = connect(server, 'tok-a', { onStateless: () => {} });
  const b = connect(server, 'tok-b');
  await Promise.all([a.ready, b.ready]);
  writeParagraph(a.document, 'Written by A.');
  await until(() => b.document.getXmlFragment(FIELD).length === 2);
  writeParagraph(b.document, 'x'.repeat(250)); // one large insertion
  await until(() => a.document.getXmlFragment(FIELD).length === 3);

  let authors;
  await until(() => {
    authors = w.storage.authors.stored.get(DOC);
    return authors?.[b.document.clientID]?.chars === 250;
  });
  assert.equal(authors[a.document.clientID].uid, 'stu-a');
  assert.equal(authors[a.document.clientID].chars, 'Written by A.'.length);
  assert.equal(authors[b.document.clientID].uid, 'stu-b');
  assert.equal(authors[b.document.clientID].bulk, 1);
  assert.ok(authors[a.document.clientID].from <= authors[a.document.clientID].to);
  assert.deepEqual(Object.keys(await server.readAuthors(DOC)).sort(), Object.keys(authors).sort());
});

test('a session id sent by a second account is credited to nobody', async () => {
  const w = storedWorld();
  const server = await start(w);
  const a = connect(server, 'tok-a');
  await a.ready;
  writeParagraph(a.document, 'Mine.');
  const idA = a.document.clientID;
  const b = connect(server, 'tok-b');
  await b.ready;
  await until(() => b.document.getXmlFragment(FIELD).length === 2);
  const clockA = Y.getState(a.document.store, idA);
  // A leaves first: its own Yjs would pick a new id on seeing the forgery, which a test can't follow.
  a.close();
  open.splice(open.findIndex((item) => item.close === a.close), 1);
  // B sends a change made with A's session id, its clock past A's last change. (Yjs itself
  // would pick a new id on seeing its own, so the change is built in a document of its own.)
  const forged = new Y.Doc();
  forged.clientID = idA;
  forged.getText('pad').insert(0, 'y'.repeat(clockA));
  forged.getText('note').insert(0, 'Pretending to be A.');
  Y.applyUpdate(b.document, Y.encodeStateAsUpdate(forged));
  const authors = await asyncUntil(async () => {
    const all = await server.readAuthors(DOC);
    return all[idA]?.disputed ? all : null;
  });
  assert.equal(authors[idA].uid, 'stu-a');
  assert.equal(authors[idA].disputed, true);
});

test('the one-time copy of old text is marked as copied, not as the copier\'s writing', async () => {
  const w = makeWorld();
  const server = await start(w);
  let seed;
  const asked = new Promise((resolve) => (seed = resolve));
  const a = connect(server, 'tok-a', { onStateless: () => seed() });
  await a.ready;
  await asked;
  // What the editor does when asked and there is older text: say so, then copy it.
  a.provider.sendStateless(JSON.stringify({ type: 'seeding' }));
  writeParagraph(a.document, 'Old text from Firestore.');
  await until(() => paragraphText(a.document) === 'Old text from Firestore.');
  const authors = await asyncUntil(async () => {
    const all = await server.readAuthors(DOC);
    return all[a.document.clientID] ? all : null;
  });
  const own = authors[a.document.clientID];
  assert.equal(own.seededBelow, Y.getState(a.document.store, a.document.clientID));
  assert.equal(own.chars, 0);
  writeParagraph(a.document, 'Now my own.');
  await asyncUntil(async () => (await server.readAuthors(DOC))[a.document.clientID].chars === 'Now my own.'.length);
});

test('a writer asked to copy older text who has none gets full credit for their typing', async () => {
  const server = await start(makeWorld());
  let seed;
  const asked = new Promise((resolve) => (seed = resolve));
  const a = connect(server, 'tok-a', { onStateless: () => seed() });
  await a.ready;
  await asked;
  writeParagraph(a.document, 'Typed, not copied.'); // nothing to copy: no announcement
  const authors = await asyncUntil(async () => {
    const all = await server.readAuthors(DOC);
    return all[a.document.clientID]?.chars ? all : null;
  });
  assert.equal(authors[a.document.clientID].chars, 'Typed, not copied.'.length);
  assert.equal(authors[a.document.clientID].seededBelow, undefined);
});

test('only the writer asked to copy can mark a change as the copy, and only once', async () => {
  const server = await start(makeWorld());
  let seed;
  const asked = new Promise((resolve) => (seed = resolve));
  const a = connect(server, 'tok-a', { onStateless: () => seed() });
  await a.ready;
  await asked;
  const b = connect(server, 'tok-b');
  await b.ready;
  b.provider.sendStateless(JSON.stringify({ type: 'seeding' })); // B was not asked
  writeParagraph(b.document, 'B wrote this.');
  a.provider.sendStateless(JSON.stringify({ type: 'seeding' }));
  writeParagraph(a.document, 'Copied once.');
  await until(() => b.document.getXmlFragment(FIELD).length === 2);
  a.provider.sendStateless(JSON.stringify({ type: 'seeding' })); // a second time does nothing
  writeParagraph(a.document, 'A wrote this.');
  const authors = await asyncUntil(async () => {
    const all = await server.readAuthors(DOC);
    return all[a.document.clientID]?.chars && all[b.document.clientID] ? all : null;
  });
  assert.equal(authors[b.document.clientID].seededBelow, undefined);
  assert.equal(authors[b.document.clientID].chars, 'B wrote this.'.length);
  assert.equal(authors[a.document.clientID].chars, 'A wrote this.'.length);
  assert.ok(authors[a.document.clientID].seededBelow > 0);
});

test('PEER-50: text put back from an earlier version leaves the credit of the one who put it back', async () => {
  const server = await start(makeWorld());
  const a = connect(server, 'tok-a');
  const b = connect(server, 'tok-b');
  await Promise.all([a.ready, b.ready]);
  writeParagraph(a.document, 'Mine.');
  const from = Y.getState(a.document.store, a.document.clientID);
  writeParagraph(a.document, 'x'.repeat(300));
  const to = Y.getState(a.document.store, a.document.clientID);
  a.provider.sendStateless(JSON.stringify({ type: 'restored', client: a.document.clientID, ranges: [from, to] }));
  const own = await asyncUntil(async () => {
    const entry = (await server.readAuthors(DOC))[a.document.clientID];
    return entry?.restored ? entry : null;
  });
  assert.deepEqual([own.restored, own.chars, own.bulk], [[from, to], 'Mine.'.length, 0]);
  // Nobody takes credit away from someone else, and nonsense is ignored.
  b.provider.sendStateless(JSON.stringify({ type: 'restored', client: a.document.clientID, ranges: [0, 5] }));
  a.provider.sendStateless(JSON.stringify({ type: 'restored', client: a.document.clientID, ranges: [9, 3] }));
  a.provider.sendStateless(JSON.stringify({ type: 'restored' }));
  writeParagraph(a.document, 'More.');
  const later = await asyncUntil(async () => {
    const entry = (await server.readAuthors(DOC))[a.document.clientID];
    return entry.chars === 'Mine.More.'.length ? entry : null;
  });
  assert.deepEqual(later.restored, [from, to]);
});
