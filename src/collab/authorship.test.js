import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { prosemirrorJSONToYXmlFragment } from 'y-prosemirror';
import * as Y from 'yjs';
import { schema } from '../editor/schema.js';
import { yFragmentToContent } from './yjsHtml.js';
import { joinSections } from './joinSections.js';
import { COPIED_IN, DISPUTED, NOT_RECORDED, buildAuthorship, fitAuthorship, fragmentBlocks } from './authorship.js';

const window = new Window();
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, pre';

/** A document as one editor session (client id) writes it. */
function session(clientID, from) {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  if (from) Y.applyUpdate(doc, Y.encodeStateAsUpdate(from));
  return doc;
}
const sync = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
function paragraph(fragment, text, at = fragment.length) {
  const p = new Y.XmlElement('paragraph');
  fragment.insert(at, [p]);
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}
const textOf = (p) => p.toArray()[0];

test('each run of text keeps the account of the session that typed it, also inside one paragraph', () => {
  const pema = session(11);
  const first = paragraph(pema.getXmlFragment('default'), 'Rivers feed the valley.');
  const dorji = session(22, pema);
  const theirs = dorji.getXmlFragment('default').toArray()[0];
  textOf(theirs).insert(23, ' And the fields.');
  textOf(theirs).delete(0, 7); // Dorji deletes "Rivers "
  paragraph(dorji.getXmlFragment('default'), 'Method.');
  sync(dorji, pema);
  assert.equal(first.toString().includes('feed the valley'), true);

  const clients = { 11: { uid: 'pema', from: 100, to: 200, chars: 23 }, 22: { uid: 'dorji', from: 150, to: 300, chars: 23 } };
  const blocks = fragmentBlocks(pema.getXmlFragment('default'), clients);
  assert.deepEqual(blocks.map((b) => ({ n: b.n, runs: b.runs.map(([k, l]) => [k, l]) })), [
    { n: 32, runs: [['pema', 16], ['dorji', 16]] },
    { n: 7, runs: [['dorji', 7]] },
  ]);
});

test('copied-in, disputed and unrecorded sessions are credited to nobody', () => {
  const seeder = session(33);
  paragraph(seeder.getXmlFragment('default'), 'Old text.');
  const seededBelow = Y.getState(seeder.store, 33);
  textOf(seeder.getXmlFragment('default').toArray()[0]).insert(9, ' New.');
  paragraph(seeder.getXmlFragment('default'), 'More.');
  const other = session(44, seeder);
  paragraph(other.getXmlFragment('default'), 'Forged.');
  const unknown = session(55, other);
  paragraph(unknown.getXmlFragment('default'), 'Before tracking.');

  const clients = {
    33: { uid: 'sonam', from: 1, to: 2, seededBelow },
    44: { uid: 'kezang', from: 1, to: 2, disputed: true },
  };
  const blocks = fragmentBlocks(unknown.getXmlFragment('default'), clients);
  assert.deepEqual(blocks.map((b) => b.runs.map(([k, l]) => [k, l])), [
    [[COPIED_IN, 9], ['sonam', 5]],
    [['sonam', 5]],
    [[DISPUTED, 7]],
    [[NOT_RECORDED, 16]],
  ]);
});

test('the text blocks are the HTML\'s p, h and pre elements in order, with the same lengths', () => {
  const t = (text) => ({ type: 'text', text });
  const p = (...content) => ({ type: 'paragraph', content });
  const json = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [t('Rivers & "lakes"')] },
      p(t('a < b'), { type: 'hardBreak' }, t('after break')),
      p(),
      { type: 'blockquote', content: [p(t('quoted'))] },
      { type: 'codeBlock', content: [t('const a = 1;\n  b();')] },
      { type: 'horizontalRule' },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('one')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('nested'))] }] }] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(t('done'))] }] },
      {
        type: 'table',
        content: [
          { type: 'tableRow', content: [{ type: 'tableHeader', content: [p(t('Head'))] }, { type: 'tableHeader', content: [p(t('H2'))] }] },
          { type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('cell'))] }, { type: 'tableCell', content: [p()] }] },
        ],
      },
      p(t('end')),
    ],
  };
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('default');
  prosemirrorJSONToYXmlFragment(schema, json, fragment);

  const clients = { [doc.clientID]: { uid: 'u', from: 1, to: 2 } };
  const blocks = fragmentBlocks(fragment, clients);
  const host = window.document.createElement('div');
  host.innerHTML = yFragmentToContent(fragment).html;
  const elements = [...host.querySelectorAll(BLOCKS)];
  assert.equal(blocks.length, elements.length);
  assert.deepEqual(blocks.map((b) => b.n), elements.map((el) => el.textContent.length));

  // With sections, joinSections puts a title heading before each part: a block of its own.
  const parts = [
    { id: 'a', title: 'Intro & aims', depth: 0, ...yFragmentToContent(fragment), blocks, clients, doc: 'd1' },
    { id: 'b', title: 'Method', depth: 1, ...yFragmentToContent(fragment), blocks, clients, doc: 'd2' },
  ];
  const authorship = buildAuthorship(parts, { u: 'Ugyen' });
  host.innerHTML = joinSections(parts).html;
  const joined = [...host.querySelectorAll(BLOCKS)];
  assert.deepEqual(authorship.blocks.map((b) => b.n), joined.map((el) => el.textContent.length));
  assert.deepEqual(authorship.blocks.filter((b) => b.title).map((b) => b.section), [0, 1]);
});

test('the stored form: authors, flat runs, when, who started each block, and totals', () => {
  const clients = {
    1: { uid: 'pema', from: 100, to: 400, chars: 50, bulk: 1 },
    2: { uid: 'dorji', from: 50, to: 120, chars: 9 },
    3: { uid: 'pema', from: 500, to: 600, chars: 4 },
  };
  const blocks = [
    { n: 13, runs: [['pema', 4], ['pema', 3], ['dorji', 6]], clientIds: ['1', '2'] },
    { n: 5, runs: [[NOT_RECORDED, 5]], clientIds: ['9'] },
  ];
  const out = buildAuthorship([{ title: 'Only', blocks, clients, doc: 'd' }], { pema: 'Pema', dorji: 'Dorji' });
  assert.equal(out.version, 1);
  assert.deepEqual(out.authors, [
    { uid: 'pema', name: 'Pema', chars: 7, inserted: 54, sessions: 2, bulk: 1 },
    { uid: 'dorji', name: 'Dorji', chars: 6, inserted: 9, sessions: 1, bulk: 0 },
  ]);
  assert.deepEqual(out.blocks, [
    { n: 13, section: 0, runs: [0, 7, 1, 6], from: 50, to: 400, origin: 1 },
    { n: 5, section: 0, runs: [NOT_RECORDED, 5] },
  ]);
});

test('a very long document keeps the first blocks and says it was cut', () => {
  const big = { version: 1, authors: [], blocks: Array.from({ length: 5000 }, () => ({ n: 10, section: 0, runs: [0, 10] })) };
  const out = fitAuthorship(big, 20_000);
  assert.equal(out.truncated, true);
  assert.ok(out.blocks.length > 100 && out.blocks.length < 5000);
  assert.ok(JSON.stringify(out).length <= 20_000);
  assert.equal(fitAuthorship({ version: 1, authors: [], blocks: [] }).truncated, undefined);
});
