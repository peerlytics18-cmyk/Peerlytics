import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { JSDOM } from 'jsdom';
import { EditorState, TextSelection } from 'prosemirror-state';
import { schema } from './schema.js';
import { fragmentToHtml, htmlToDoc } from './html.js';
import { linkRange } from './commands.js';
import { citeAt, citeOrder, deleteInside, insideRanges, putInside, refreshCites, refsKey, refsPlugin, removeInside, restyleCites } from './refs.js';
import { TOOL } from './find.js';
import { finishHtml } from './finish.js';
import { loadMath } from './math.js';
import { DEFAULT_PAGE_SETUP } from '../utils/pageSetup.js';
import { buildPrintHtml } from '../utils/printDocument.js';

const dom = new Window().document;
const { DOMParser } = new JSDOM('').window;
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`;
const book = { type: 'book', authors: 'Dorji, Karma', year: '2023', title: 'Rain' };
const web = { type: 'web', authors: 'Aum, Pema', year: '2020', title: 'Snow', url: 'https://example.org' };
const refs = { sources: { aaaaaa: book, bbbbbb: web, cccccc: { type: 'web', title: 'Never cited' } }, notes: { dddddd: 'See <b>here</b>', eeeeee: 'Second' } };

function editor(html, at = 1) {
  let state = EditorState.create({ schema, doc: htmlToDoc(html, { dom }), plugins: [refsPlugin()] });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)).setMeta(refsKey, { refs }));
  const run = (cmd) => {
    let last = null;
    const ok = cmd(state, (tr) => { last = tr; state = state.apply(tr); });
    return { ok, tr: last };
  };
  return { run, get state() { return state; }, get html() { return fragmentToHtml(state.doc, { dom }); } };
}

test('a citation goes in at the cursor as a link, is found again and read back', () => {
  const e = editor('<p>Rain falls</p>', 11);
  const { ok, tr } = e.run(putInside('#cite-aaaaaa', '(Dorji, 2023)'));
  assert.equal(ok, true);
  assert.equal(tr.getMeta(TOOL), true, 'not recorded as a paste');
  assert.equal(e.html, `<p>Rain falls${link('#cite-aaaaaa', '(Dorji, 2023)')}</p>`);
  assert.equal(fragmentToHtml(htmlToDoc(e.html, { dom }), { dom }), e.html);
  assert.deepEqual(insideRanges(e.state.doc).map((r) => [r.kind, r.ids, r.text]), [['cite', ['aaaaaa'], '(Dorji, 2023)']]);
  e.run((s, d) => d(s.tr.setSelection(TextSelection.create(s.doc, 14))));
  assert.equal(citeAt(e.state).href, '#cite-aaaaaa');
  assert.equal(linkRange(e.state), null, 'the link box does not offer to edit it');
});

test('it does not go in code or with an unknown address', () => {
  assert.equal(editor('<pre><code>x</code></pre>').run(putInside('#fn-dddddd', '*')).ok, false);
  assert.equal(editor('<p>x</p>').run(putInside('javascript:alert(1)', 'x')).ok, false);
});

test('Backspace and Delete take a whole footnote or equation, but edit a citation as text', () => {
  const html = `<p>a${link('#eq-ffffff', 'x^{2}')}b${link('#fn-dddddd', '*')}</p>`;
  const back = editor(html, 7);
  assert.equal(back.run(deleteInside(-1)).ok, true);
  assert.equal(back.html, `<p>ab${link('#fn-dddddd', '*')}</p>`);
  const next = editor(html, 2);
  assert.equal(next.run(deleteInside(1)).ok, true);
  assert.equal(next.html, `<p>ab${link('#fn-dddddd', '*')}</p>`);
  assert.equal(editor(html, 8).run(deleteInside(-1)).ok, false);
  assert.equal(editor(`<p>${link('#cite-aaaaaa', '(Dorji, 2023)')}</p>`, 14).run(deleteInside(-1)).ok, false);
});

test('changing and removing one, and citations that follow a corrected source', () => {
  const e = editor(`<p>${link('#eq-ffffff', 'x')} ${link('#cite-aaaaaa', '(Dorji, 2023, p. 4)')}</p>`);
  e.run(putInside('#eq-ffffff', 'y', insideRanges(e.state.doc)[0]));
  e.run(refreshCites('aaaaaa', book, { ...book, year: '2024' }));
  assert.equal(e.html, `<p>${link('#eq-ffffff', 'y')} ${link('#cite-aaaaaa', '(Dorji, 2024, p. 4)')}</p>`);
  e.run(removeInside(insideRanges(e.state.doc)[0]));
  assert.equal(e.html, `<p> ${link('#cite-aaaaaa', '(Dorji, 2024, p. 4)')}</p>`);
});

test('the finished document has numbered notes, drawn equations and the cited sources in order', async () => {
  await loadMath();
  const html = `<h1>Intro</h1><p>One${link('#fn-dddddd', '*')} two${link('#fn-eeeeee', '*')} gone${link('#fn-zzzzzz', '*')} ${link('#cite-aaaaaa+bbbbbb', '(Aum, 2020; Dorji, 2023)')}</p><p>${link('#eq-ffffff', '\\frac{a}{b}')}</p>`;
  const done = finishHtml(html, { setup: { ...DEFAULT_PAGE_SETUP, toc: true }, refs, dom: DOMParser });
  const body = new DOMParser().parseFromString(done.html, 'text/html').body;
  assert.deepEqual([...body.querySelectorAll('sup')].map((s) => s.textContent), ['1', '2']);
  assert.ok(!body.textContent.includes('*'));
  assert.deepEqual([...body.querySelectorAll('.doc-note-text')].map((p) => p.textContent), ['1. See <b>here</b>', '2. Second']);
  assert.deepEqual([...body.querySelectorAll('.doc-ref')].map((p) => p.textContent), ['Aum, P. (2020). Snow. https://example.org', 'Dorji, K. (2023). Rain.']);
  assert.equal(body.querySelector('.doc-cite').getAttribute('href'), '#doc-src-aaaaaa');
  assert.ok(body.querySelector('.doc-eq-block math mfrac'));
  assert.match(done.front, />Intro<.*>Notes<.*>References</s);
  assert.match(buildPrintHtml({ title: 'T', html, refs, dom: DOMParser }), /class="doc-ref"/);
});

test('a source or note that was deleted leaves plain text behind, and no empty lists', () => {
  const html = `<p>As ${link('#cite-zzzzzz', '(Old, 2001)')} says${link('#fn-zzzzzz', '*')}</p>`;
  assert.equal(finishHtml(html, { setup: DEFAULT_PAGE_SETUP, refs: null, dom: DOMParser }).html, '<p>As (Old, 2001) says</p>');
});

// ---- PEER-57: Harvard and IEEE ----

test('PEER-57: Harvard and IEEE in the finished document; IEEE numbers by first citation', () => {
  const html = `<p>First ${link('#cite-bbbbbb', '(Aum, 2020, p. 7)')} then ${link('#cite-aaaaaa', 'Dorji (2023)')} and ${link('#cite-bbbbbb', '(Aum, 2020)')}</p>`;
  const ieee = new DOMParser().parseFromString(finishHtml(html, { setup: { ...DEFAULT_PAGE_SETUP, citeStyle: 'ieee' }, refs, dom: DOMParser }).html, 'text/html').body;
  assert.deepEqual([...ieee.querySelectorAll('.doc-cite')].map((a) => a.textContent), ['[1, p. 7]', 'Dorji [2]', '[1]']);
  assert.deepEqual([...ieee.querySelectorAll('.doc-ref')].map((p) => p.textContent), ['[1] P. Aum, “Snow,” 2020. [Online]. Available: https://example.org', '[2] K. Dorji, Rain. 2023.']);
  assert.ok(ieee.querySelector('.doc-ref-num'));
  const harvard = new DOMParser().parseFromString(finishHtml(html, { setup: { ...DEFAULT_PAGE_SETUP, citeStyle: 'harvard' }, refs, dom: DOMParser }).html, 'text/html').body;
  assert.deepEqual([...harvard.querySelectorAll('.doc-cite')].map((a) => a.textContent), ['(Aum, 2020, p. 7)', 'Dorji (2023)', '(Aum, 2020)']);
  assert.deepEqual([...harvard.querySelectorAll('.doc-ref')].map((p) => p.textContent), ['Aum, P. (2020) Snow. Available at: https://example.org.', 'Dorji, K. (2023) Rain.']);
});

test('PEER-57: switching style rewrites the citations in the text and keeps page and reading', () => {
  const e = editor(`<p>A ${link('#cite-bbbbbb', '(Aum, 2020, p. 7)')} B ${link('#cite-aaaaaa', 'Dorji (2023)')}</p>`);
  assert.deepEqual(citeOrder(e.state), ['bbbbbb', 'aaaaaa']);
  assert.equal(e.run(restyleCites('ieee', refs.sources)).ok, true);
  assert.deepEqual(insideRanges(e.state.doc).map((r) => r.text), ['[1, p. 7]', 'Dorji [2]']);
  e.run(restyleCites('apa', refs.sources));
  assert.deepEqual(insideRanges(e.state.doc).map((r) => r.text), ['(Aum, 2020, p. 7)', 'Dorji (2023)']);
  assert.equal(e.run(restyleCites('apa', refs.sources)).ok, false, 'nothing to change');
  // A corrected source in IEEE: written again from the source, the number stays.
  e.run(restyleCites('ieee', refs.sources));
  e.run(refreshCites('aaaaaa', book, { ...book, authors: 'Wangmo, Sonam' }, 'ieee', refs.sources));
  assert.deepEqual(insideRanges(e.state.doc).map((r) => r.text), ['[1, p. 7]', 'Wangmo [2]']);
});
