import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { JSDOM } from 'jsdom';
import { EditorState } from 'prosemirror-state';
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import * as Y from 'yjs';
import { schema } from '../editor/schema.js';
import { fragmentToHtml, htmlToDoc } from '../editor/html.js';
import { makeSanitizer } from '../utils/sanitizeHtml.js';
import { TOOL } from '../editor/find.js';
import { RESTORED, fragmentBlocks } from '../collab/authorship.js';
import { restoreDoc, restoreSteps } from './restore.js';

const dom = new Window().document;
const read = (html) => htmlToDoc(html, { dom });
const p = (...texts) => texts.map((t) => `<p>${t}</p>`).join('');

/** An editor without a screen; with `ydoc` every change also goes into the live document. */
function fakeView(doc, ydoc = null) {
  const view = {
    state: EditorState.create({ schema, doc }),
    sent: [],
    dispatch(tr) {
      view.sent.push(tr);
      view.state = view.state.apply(tr);
      if (ydoc) write(ydoc, view.state.doc);
    },
  };
  return view;
}
const write = (ydoc, doc) => ydoc.transact(() => updateYFragment(ydoc, ydoc.getXmlFragment('default'), doc, { mapping: new Map(), isOMark: new Map() }));

test('only the paragraphs that differ are replaced, and never as a paste', () => {
  const now = read(`<h1>T</h1>${p('One', 'Two changed', 'Three', 'Added')}`);
  const old = read(`<h1>T</h1>${p('One', 'Two', 'Three')}`);
  const view = fakeView(now);
  assert.deepEqual(restoreDoc(view, old), []);
  assert.ok(view.state.doc.eq(old));
  assert.equal(view.sent.length, 2);
  assert.ok(view.sent.every((tr) => tr.getMeta(TOOL)));
  assert.deepEqual(restoreSteps(old, old), []);
});

test('any two documents can be turned into each other', () => {
  const html = ['', p('A'), p('A', 'B', 'C'), p('C', 'A'), `<ul><li>${p('x')}</li></ul>${p('B')}<hr>`, p(...Array.from({ length: 300 }, (_, i) => (i % 2 ? `k${i}` : `a${i}`))), p(...Array.from({ length: 300 }, (_, i) => (i % 2 ? `k${i}` : `b${i}`)))];
  for (const a of html) for (const b of html) {
    const view = fakeView(read(a));
    restoreDoc(view, read(b));
    view.state.doc.check();
    assert.ok(view.state.doc.eq(read(b)));
    assert.ok(view.sent.length <= 60);
  }
});

test('restored text is credited to nobody and the rest keeps its author', () => {
  const pema = new Y.Doc();
  pema.clientID = 11;
  write(pema, read(p('Pema wrote this.', 'And this.')));
  const dorji = new Y.Doc();
  dorji.clientID = 22;
  Y.applyUpdate(dorji, Y.encodeStateAsUpdate(pema));
  write(dorji, read(p('Pema wrote this.', 'Dorji wrote over it.'))); // Dorji's own writing first
  const view = fakeView(yXmlFragmentToProseMirrorRootNode(dorji.getXmlFragment('default'), schema), dorji);
  const old = read(p('Pema wrote this.', 'And this.', 'Lost part.'));
  const ranges = restoreDoc(view, old, dorji);
  assert.ok(ranges.length >= 2);
  assert.ok(yXmlFragmentToProseMirrorRootNode(dorji.getXmlFragment('default'), schema).eq(old));

  const clients = { 11: { uid: 'pema' }, 22: { uid: 'dorji', restored: ranges } };
  const keys = () => fragmentBlocks(dorji.getXmlFragment('default'), clients).map((b) => [...new Set(b.runs.map((r) => r[0]))]);
  assert.deepEqual(keys()[0], ['pema']);
  assert.ok(keys()[1].includes(RESTORED));
  assert.deepEqual(keys()[2], [RESTORED]);
  // What Dorji types after that is Dorji's.
  write(dorji, read(p('Pema wrote this.', 'And this.', 'Lost part. Mine now.')));
  assert.deepEqual(keys()[2], [RESTORED, 'dorji']);
});

test('cleaning a stored version loses nothing the editor can make', () => {
  const sanitize = makeSanitizer(new JSDOM('').window);
  const src = 'data:image/png;base64,AAAA';
  const html = [
    '<h2 style="text-align: center">T</h2><p data-page-break="true"><strong>b</strong> <a href="#cite-aaaaaa">(A, 2020)</a> <a href="https://x.test">x</a></p>',
    '<ol start="3"><li><p>three</p></li></ol><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>done</p></li></ul>',
    `<img src="${src}" alt="a" data-width="50" data-align="left" data-caption="Cap"><blockquote><p>q</p></blockquote><pre><code>c</code></pre><hr>`,
    '<table><tbody><tr><th colspan="2"><p>h</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table>',
  ].join('');
  const stored = fragmentToHtml(read(html), { dom });
  assert.ok(read(sanitize(stored)).eq(read(stored)), sanitize(stored));
  assert.equal(sanitize('<img src="x" onerror="alert(1)">'), '');
});
