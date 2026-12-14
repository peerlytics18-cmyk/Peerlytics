import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { prosemirrorJSONToYXmlFragment } from 'y-prosemirror';
import * as Y from 'yjs';
import { schema } from '../editor/schema.js';
import { COLLAB_FIELD } from './collab.js';
import { exportSections, joinSections } from './sectionsExport.js';

// HTML serialising needs a DOM; the browser has one, node:test gets happy-dom.
globalThis.window = new Window();
globalThis.document = globalThis.window.document;

const paragraphs = (...texts) => ({
  type: 'doc',
  content: texts.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
});
function sectionDoc(...texts) {
  const doc = new Y.Doc();
  prosemirrorJSONToYXmlFragment(schema, paragraphs(...texts), doc.getXmlFragment(COLLAB_FIELD));
  return doc;
}

test('every section is exported from its own live document, titles first', () => {
  const docs = { default: sectionDoc('Rivers matter.'), m1: sectionDoc('We asked ten villages.', 'Then we measured.'), m2: sectionDoc('Ten <villages>.') };
  const sections = [
    { id: 'default', title: 'Introduction', depth: 0 },
    { id: 'm1', title: 'Method', depth: 0 },
    { id: 'm2', title: 'Sampling & "data"', depth: 1 },
  ];
  const out = exportSections(sections, (id) => docs[id], schema);
  assert.equal(
    out.html,
    '<h1 data-tab-id="default">Introduction</h1><p>Rivers matter.</p>' +
      '<h1 data-tab-id="m1">Method</h1><p>We asked ten villages.</p><p>Then we measured.</p>' +
      '<h2 data-tab-id="m2">Sampling &amp; &quot;data&quot;</h2><p>Ten &lt;villages&gt;.</p>'
  );
  assert.equal(out.text, 'Introduction\nRivers matter.\n\nMethod\nWe asked ten villages.\n\nThen we measured.\n\nSampling & "data"\nTen <villages>.');
  assert.deepEqual(out.tabs, [
    { id: 'default', title: 'Introduction', depth: 0, wordCount: 2 },
    { id: 'm1', title: 'Method', depth: 0, wordCount: 7 },
    { id: 'm2', title: 'Sampling & "data"', depth: 1, wordCount: 2 },
  ]);
});

test('a document with one section is saved exactly as before sections', () => {
  const out = exportSections([{ id: 'default', title: 'Section 1', depth: 0 }], () => sectionDoc('Just text.'), schema);
  assert.equal(out.html, '<p>Just text.</p>');
  assert.equal(out.text, 'Just text.');
});

test('depth is capped for the report, which takes three levels', () => {
  const out = joinSections([
    { id: 'a', title: 'A', depth: 0, html: '', text: '' },
    { id: 'b', title: 'B', depth: 5, html: '', text: '' },
  ]);
  assert.equal(out.html, '<h1 data-tab-id="a">A</h1><h3 data-tab-id="b">B</h3>');
  assert.equal(out.tabs[1].depth, 2);
});
