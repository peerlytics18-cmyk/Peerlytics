import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Y from 'yjs';
import { legacyTabs, startingSections } from './legacy.js';

/** A whole-file live document as document tabs left it (src/collab/tabs.js). */
function oldDocument(tabs) {
  const doc = new Y.Doc();
  doc.transact(() => {
    for (const t of tabs) doc.getArray('tabs').push([t instanceof Y.Map ? t : new Y.Map(Object.entries(t))]);
  });
  return Y.encodeStateAsUpdate(doc);
}

test('old tabs become sections with the same ids, titles and outline', () => {
  const state = oldDocument([
    { id: 'default', title: 'Introduction', parentId: null, order: 0 },
    { id: 'k3j2', title: '  Method  ', parentId: null, order: 1 },
    { id: 'k9', title: 'Sampling', parentId: 'k3j2', order: 0 },
  ]);
  assert.deepEqual(legacyTabs(state), [
    { id: 'default', title: 'Introduction', parentId: null, order: 0 },
    { id: 'k3j2', title: 'Method', parentId: null, order: 1 },
    { id: 'k9', title: 'Sampling', parentId: 'k3j2', order: 0 },
  ]);
});

test('bad entries are skipped, duplicates keep the first, lost parents go to the top', () => {
  const state = oldDocument([
    { id: 'a', title: 'First', parentId: null, order: 0 },
    { id: 'a', title: 'Copy', parentId: null, order: 1 },
    { id: 'bad/id', title: 'X', parentId: null, order: 2 },
    { title: 'No id', parentId: null, order: 3 },
    { id: 'b', title: '', parentId: 'gone', order: 'x' },
  ]);
  assert.deepEqual(legacyTabs(state), [
    { id: 'a', title: 'First', parentId: null, order: 0 },
    { id: 'b', title: 'Untitled section', parentId: null, order: 1 },
  ]);
});

test('a file with no old tabs starts with one section that keeps its text', () => {
  const expected = [{ id: 'default', title: 'Section 1', parentId: null, order: 0 }];
  assert.deepEqual(startingSections(null), expected);
  assert.deepEqual(startingSections(new Uint8Array()), expected);
  const plain = new Y.Doc();
  plain.getXmlFragment('default').insert(0, [new Y.XmlElement('paragraph')]);
  assert.deepEqual(startingSections(Y.encodeStateAsUpdate(plain)), expected);
});
