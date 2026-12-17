import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import * as Y from 'yjs';
import { schema } from '../editor/schema.js';
import { docToText, fragmentToHtml } from '../editor/html.js';
import { yFragmentToContent } from './yjsHtml.js';

// The editor's own serializer needs a DOM; the server-side one doesn't.
const window = new Window();
const dom = window.document;

const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const m = (type, attrs) => (attrs ? { type, attrs } : { type });
const IMG = 'data:image/png;base64,iVBORw0KGgo=';

// Every node and mark of src/editor/schema.js, with the characters that need escaping.
const EVERYTHING = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [t('Rivers & "lakes"')] },
    { type: 'heading', attrs: { level: 2, textAlign: 'center' }, content: [t('Method')] },
    { type: 'heading', attrs: { level: 3, textAlign: 'right' }, content: [t('Sampling')] },
    { type: 'paragraph', attrs: { textAlign: 'justify' }, content: [t('a < b > c d')] },
    { type: 'paragraph', attrs: { lineHeight: '1.5', spaceBefore: 0, spaceAfter: 12, indent: 2, pageBreak: true }, content: [t('spaced')] },
    { type: 'heading', attrs: { level: 2, textAlign: 'center', lineHeight: '2', pageBreak: true }, content: [t('New page')] },
    p(),
    p(
      t('plain '),
      t('bold ', m('bold')),
      t('bold italic ', m('bold'), m('italic')),
      t('bold link', m('link', { href: 'https://example.com/?a=1&b="2"' }), m('bold')),
      t(' under', m('underline')),
      t(' strike', m('strike')),
      t(' code', m('code')),
      { type: 'hardBreak' },
      t('after break', m('bold')),
      { type: 'hardBreak', marks: [m('bold')] },
      t('coloured', m('textStyle', { color: '#ff0000', fontSize: null })),
      t('sized', m('textStyle', { color: null, fontSize: '14pt' })),
      t('both', m('textStyle', { color: 'rgb(1, 2, 3)', fontSize: '24pt' })),
      t('font', m('textStyle', { color: null, fontSize: null, fontFamily: 'Times New Roman' })),
      t('font too', m('textStyle', { color: '#123456', fontSize: '12pt', fontFamily: 'Georgia' })),
      t('pen', m('marker', { color: '#a5d6a7' })),
      t('ai', m('highlight', { type: 'ai-generated', reason: 'Looks "generated" <maybe> & more', id: 'f1' })),
      t('pasted', m('highlight', { type: 'plagiarism', reason: '', id: 'f2' })),
      t('all', m('link', { href: 'mailto:a@b.c' }), m('bold'), m('italic'), m('underline'), m('strike'), m('textStyle', { color: '#00f', fontSize: '9pt' }), m('marker', { color: '#fff59d' }))
    ),
    { type: 'blockquote', content: [p(t('quoted one')), p(t('quoted two'))] },
    { type: 'codeBlock', attrs: { language: 'js' }, content: [t('const a = 1 < 2;\n  return "x" && y;')] },
    { type: 'horizontalRule' },
    { type: 'image', attrs: { src: IMG, alt: 'A "chart"', title: '' } },
    { type: 'image', attrs: { src: IMG, alt: '', title: 'Figure & 1' } },
    { type: 'image', attrs: { src: IMG, alt: 'x', title: '', width: 50, align: 'right', caption: 'Rainfall "2024" & after' } },
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [p(t('one')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('nested'))] }] }] },
        { type: 'listItem', content: [p(t('two'))] },
      ],
    },
    { type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p(t('first'))] }] },
    { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [p(t('third'))] }] },
    {
      type: 'taskList',
      content: [
        { type: 'taskItem', attrs: { checked: true }, content: [p(t('done'))] },
        { type: 'taskItem', attrs: { checked: false }, content: [p(t('to do'))] },
      ],
    },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', attrs: { colspan: 1, rowspan: 1, colwidth: [120] }, content: [p(t('Name'))] },
            { type: 'tableHeader', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t('Score'))] },
          ],
        },
        {
          type: 'tableRow',
          content: [{ type: 'tableCell', attrs: { colspan: 2, rowspan: 1, colwidth: [100, 50] }, content: [p(t('wide')), p(t('cell'))] }],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', attrs: { colspan: 1, rowspan: 2, colwidth: null }, content: [p(t('tall'))] },
            { type: 'tableCell', content: [p()] },
          ],
        },
      ],
    },
    p(t('The end.')),
  ],
};

function liveFragment(json) {
  const ydoc = new Y.Doc();
  const fragment = ydoc.getXmlFragment('default');
  prosemirrorJSONToYXmlFragment(schema, json, fragment);
  return fragment;
}

function editorOutput(fragment) {
  const node = yXmlFragmentToProseMirrorRootNode(fragment, schema);
  return { html: fragmentToHtml(node, { schema, dom }), text: docToText(node) };
}

test('every node and mark comes out exactly as the editor writes it', () => {
  const fragment = liveFragment(EVERYTHING);
  const expected = editorOutput(fragment);
  const actual = yFragmentToContent(fragment);
  assert.equal(actual.html, expected.html);
  assert.equal(actual.text, expected.text);
  // A sanity check that the comparison saw something.
  assert.match(actual.html, /<table><tbody><tr><th data-colwidth="120">/);
  assert.match(actual.text, /^Rivers & "lakes"\n\nMethod/);
});

test('each block and mark on its own matches too', () => {
  for (const block of EVERYTHING.content) {
    const fragment = liveFragment({ type: 'doc', content: [block] });
    assert.deepEqual(yFragmentToContent(fragment), editorOutput(fragment), JSON.stringify(block).slice(0, 80));
  }
});

test('edits made through Yjs later, as other writers do, still match', () => {
  const fragment = liveFragment({ type: 'doc', content: [p(t('Hello brave new world'))] });
  const text = fragment.get(0).get(0);
  fragment.doc.transact(() => {
    text.format(6, 5, { bold: {} });
    text.format(0, 11, { italic: {} });
    text.insert(text.length, ' & more', { underline: {} });
    text.delete(0, 1);
    text.insert(0, 'h');
  });
  const actual = yFragmentToContent(fragment);
  assert.deepEqual(actual, editorOutput(fragment));
  assert.equal(actual.html, '<p>h<em>ello </em><strong><em>brave</em></strong> new world<u> &amp; more</u></p>');
});

test('an empty document is empty', () => {
  const ydoc = new Y.Doc();
  assert.deepEqual(yFragmentToContent(ydoc.getXmlFragment('default')), { html: '', text: '' });
});

test('nodes and marks the schema does not know are left out, hashed mark names are read', () => {
  const ydoc = new Y.Doc();
  const fragment = ydoc.getXmlFragment('default');
  const para = new Y.XmlElement('paragraph');
  const strange = new Y.XmlElement('mystery');
  fragment.insert(0, [para, strange]);
  const text = new Y.XmlText();
  para.insert(0, [text]);
  text.insert(0, 'kept', { 'bold--AbCd1234': {}, sparkle: { on: true } });
  strange.insert(0, [new Y.XmlText('gone')]);
  assert.deepEqual(yFragmentToContent(fragment), { html: '<p><strong>kept</strong></p>', text: 'kept' });
});
