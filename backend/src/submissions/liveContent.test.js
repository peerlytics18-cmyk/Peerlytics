import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Y from 'yjs';
import { liveSource } from '../collab/liveSource.js';
import { readLiveFile } from './liveContent.js';

const G = 'g1';
const F = 'f1';
const name = (sectionId) => `group:${G}:file:${F}${sectionId ? `:section:${sectionId}` : ''}`;

/** A Yjs state whose fragment(s) hold paragraphs, as y-prosemirror writes them. */
function state(fragments) {
  const doc = new Y.Doc();
  for (const [fragmentName, paragraphs] of Object.entries(fragments)) {
    const fragment = doc.getXmlFragment(fragmentName);
    fragment.insert(
      0,
      paragraphs.map((text) => {
        const p = new Y.XmlElement('paragraph');
        p.insert(0, [new Y.XmlText(text)]);
        return p;
      })
    );
  }
  return Y.encodeStateAsUpdate(doc);
}

/** Just enough Firestore for readLiveFile: groups/{g}/files/{f}/sections and collabDocs. */
function fakeDb({ sections = {}, collabDocs = {} } = {}) {
  const docs = Object.entries(sections).map(([id, data]) => ({ id, data: () => data }));
  return {
    collection(top) {
      if (top === 'collabDocs') {
        return { doc: (id) => ({ get: async () => ({ exists: id in collabDocs, get: () => collabDocs[id] }) }) };
      }
      return { doc: () => ({ collection: () => ({ doc: () => ({ collection: () => ({ get: async () => ({ empty: !docs.length, docs }) }) }) }) }) };
    },
  };
}
const memorySource = (states) => ({ read: async (n) => states[n] ?? null });

test('without sections the whole-file live document is the text', async () => {
  const source = memorySource({ [name()]: state({ default: ['Rivers & lakes.', 'Second.'] }) });
  const out = await readLiveFile({ db: fakeDb(), groupId: G, fileId: F, source });
  assert.deepEqual(out, { html: '<p>Rivers &amp; lakes.</p><p>Second.</p>', text: 'Rivers & lakes.\n\nSecond.', tabs: null });
});

test('sections are joined in outline order with their titles, and who wrote what is frozen with them', async () => {
  const sections = {
    b: { title: 'Method', order: 1, parentId: null, ownerId: 'stu-2', ownerName: 'Dorji', editorIds: ['stu-1'], status: 'review' },
    default: { title: 'Introduction', order: 0, parentId: null, ownerId: 'stu-1', ownerName: 'Pema', status: 'done' },
    c: { title: 'Sampling', order: 0, parentId: 'b', ownerId: null },
  };
  const source = memorySource({
    [name('default')]: state({ default: ['Why rivers matter.'] }),
    [name('b')]: state({ default: ['We asked ten villages.'] }),
    // c was never opened since sections came: its text is still in the whole-file document.
    [name()]: state({ default: ['old intro'], 'tab:c': ['From the old tab.'] }),
  });
  const out = await readLiveFile({ db: fakeDb({ sections }), groupId: G, fileId: F, source });
  assert.equal(
    out.html,
    '<h1 data-tab-id="default">Introduction</h1><p>Why rivers matter.</p>' +
      '<h1 data-tab-id="b">Method</h1><p>We asked ten villages.</p>' +
      '<h2 data-tab-id="c">Sampling</h2><p>From the old tab.</p>'
  );
  assert.equal(out.text, 'Introduction\nWhy rivers matter.\n\nMethod\nWe asked ten villages.\n\nSampling\nFrom the old tab.');
  assert.deepEqual(out.tabs, [
    { id: 'default', title: 'Introduction', depth: 0, wordCount: 3, ownerId: 'stu-1', ownerName: 'Pema', editorIds: [], status: 'done' },
    { id: 'b', title: 'Method', depth: 0, wordCount: 4, ownerId: 'stu-2', ownerName: 'Dorji', editorIds: ['stu-1'], status: 'review' },
    { id: 'c', title: 'Sampling', depth: 1, wordCount: 4, ownerId: null, ownerName: null, editorIds: [], status: 'draft' },
  ]);
});

test('a file with no live text gives null, so the saved copy is used', async () => {
  assert.equal(await readLiveFile({ db: fakeDb(), groupId: G, fileId: F, source: memorySource({}) }), null);
  const empty = memorySource({ [name()]: Y.encodeStateAsUpdate(new Y.Doc()) });
  assert.equal(await readLiveFile({ db: fakeDb(), groupId: G, fileId: F, source: empty }), null);
  const blankSections = memorySource({ [name('default')]: state({ default: ['   '] }) });
  assert.equal(await readLiveFile({ db: fakeDb({ sections: { default: { title: 'S' } } }), groupId: G, fileId: F, source: blankSections }), null);
});

test('the live source reads the running collab server, else what collabDocs stored', async () => {
  const stored = state({ default: ['Stored.'] });
  const db = fakeDb({ collabDocs: { [name()]: Buffer.from(stored) } });
  const offline = liveSource(db, null);
  assert.deepEqual([...(await offline.read(name()))], [...stored]);
  assert.equal(await offline.read(name('x')), null);
  const hold = offline.freezeFile(G, F);
  hold.thaw();
  hold.seal(); // nothing to freeze without a server in this process

  const calls = [];
  const server = {
    readDocument: async (n) => (calls.push(['read', n]), stored),
    freezeFile: (g, f) => (calls.push(['freeze', g, f]), { thaw() {}, seal() {} }),
  };
  const running = liveSource(db, server);
  await running.read(name());
  running.freezeFile(G, F);
  assert.deepEqual(calls, [['read', name()], ['freeze', G, F]]);
});
