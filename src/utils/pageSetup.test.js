import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PAGE_SETUP, MARGIN_PRESETS, headerFooterSlots, normalizePageSetup, pageCss, pageLines, pageSize, presetOf } from './pageSetup.js';
import { buildPrintHtml } from './printDocument.js';
import { APA_SETUP, toggleApa } from './pageSetup.js';
import { finishHtml } from '../editor/finish.js';
import { JSDOM } from 'jsdom';

const { DOMParser } = new JSDOM('').window;

test('anything stored becomes a page that can be drawn', () => {
  assert.deepEqual(normalizePageSetup(null), DEFAULT_PAGE_SETUP);
  const s = normalizePageSetup({ paper: 'a0', margins: { top: -4, left: 99, right: 'x', bottom: null }, header: 'a\nb'.padEnd(500, 'c'), footer: 7, numbers: 'side', skipFirst: 'yes' });
  assert.deepEqual(s.margins, { top: 1, left: 5, right: 2.54, bottom: 2.54 });
  assert.equal(s.paper, 'a4');
  assert.equal(s.header.length, 120);
  assert.match(s.header, /^a bc/);
  assert.deepEqual([s.footer, s.numbers, s.skipFirst], ['', 'none', false]);
});

test('sideways paper swaps its sides, and a preset is recognised', () => {
  assert.deepEqual(pageSize({ paper: 'a4', landscape: true }), { w: 29.7, h: 21 });
  for (const p of MARGIN_PRESETS) assert.equal(presetOf({ margins: p.margins }), p.id);
  assert.equal(presetOf({ margins: { top: 1, right: 1, bottom: 1, left: 1.3 } }), 'custom');
});

test('a header text and the number in the same place share it', () => {
  const slots = headerFooterSlots(normalizePageSetup({ header: 'CTE101', headerAlign: 'right', numbers: 'header', numberAlign: 'right', numberFormat: 'n-of-total', footer: 'Group 2' }));
  assert.deepEqual(slots.header, { left: [], center: [], right: ['CTE101', '  ·  ', { field: 'page' }, ' of ', { field: 'pages' }] });
  assert.deepEqual(slots.footer.left, ['Group 2']);
});

test('the print rules carry paper, margins, texts and numbers, and typed text cannot escape', () => {
  const css = pageCss({ paper: 'letter', margins: { top: 1, right: 2, bottom: 3, left: 4 }, header: '"; } </style><script>', numbers: 'footer', numberFormat: 'page-n-of-total', skipFirst: true });
  assert.match(css, /size: 21\.59cm 27\.94cm; margin: 1cm 2cm 3cm 4cm;/);
  assert.match(css, /@bottom-center \{ content: "Page " counter\(page\) " of " counter\(pages\);/);
  assert.match(css, /@page :first \{ @top-left \{ content: none; \}/);
  assert.doesNotMatch(css, /<|script>/);
  assert.match(css, /\\22 \\3b {2}\\7d {2}\\3c \\2f style/);
  const html = buildPrintHtml({ title: 'T', html: '<p>x</p>', pageSetup: { landscape: true }, dom: DOMParser });
  assert.match(html, /@page \{ size: 29\.7cm 21cm;/);
  assert.match(html, /\[data-page-break="true"\] \{ break-before: page/);
});

test('page ends are counted from the start and from every forced page', () => {
  assert.deepEqual(pageLines(90, [], 100), { lines: [], pages: 1 });
  assert.deepEqual(pageLines(250, [], 100), { lines: [100, 200], pages: 3 });
  // 150 px, then a forced page with 120 px: two pages each.
  assert.deepEqual(pageLines(270, [150], 100), { lines: [100, 250], pages: 4 });
  // A break on the very first paragraph makes no empty page.
  assert.deepEqual(pageLines(90, [0], 100), { lines: [], pages: 1 });
});

test('PEER-48: APA turns on its look and off again, keeping the header and the paper', () => {
  const on = toggleApa({ paper: 'letter', header: 'Group 2', margins: { top: 1, right: 1, bottom: 1, left: 1 } });
  assert.deepEqual([on.style, on.numbers, on.numberAlign, on.paper, on.header], ['apa', 'header', 'right', 'letter', 'Group 2']);
  assert.deepEqual(on.margins, APA_SETUP.margins);
  const off = toggleApa(on);
  assert.deepEqual([off.style, off.numbers, off.header], ['normal', 'none', 'Group 2']);
  assert.equal(toggleApa({ ...on, numbers: 'footer' }).numbers, 'footer', 'a number the group chose stays');
  assert.match(buildPrintHtml({ title: 'T', html: '', pageSetup: on, dom: DOMParser }), /<body class="apa">/);
});

test('PEER-48: cover, contents and figure numbers are put in as text', () => {
  const setup = normalizePageSetup({ toc: true, cover: { on: true, title: '<b>Rivers</b>', members: 'Ann, Bo' } });
  const html = '<h1>Intro</h1><img src="data:image/png;base64,aa" data-caption="Rain &lt;i&gt;"><h2>Method</h2><img src="data:image/png;base64,bb" data-caption="Soil" data-align="left">';
  const out = finishHtml(html, { setup, title: 'File', dom: DOMParser });
  assert.match(out.front, /<h1 class="doc-cover-title">&lt;b&gt;Rivers&lt;\/b&gt;<\/h1><p class="doc-cover-members">Ann, Bo<\/p>/);
  assert.match(out.front, /<p class="doc-toc-2"><a href="#doc-h2">Method<\/a>/);
  assert.match(out.html, /Figure 1\. Rain &lt;i&gt;<\/p>/);
  assert.match(out.html, /style="text-align: left">Figure 2\. Soil/);
  assert.equal(finishHtml('<p>x</p>', { setup: normalizePageSetup({ toc: true }), dom: DOMParser }).front, '', 'no headings, no empty list');
});

test('PEER-57: the reference style is APA unless Harvard or IEEE is chosen', async () => {
  const { normalizePageSetup } = await import('./pageSetup.js');
  assert.equal(normalizePageSetup(null).citeStyle, 'apa');
  assert.equal(normalizePageSetup({ citeStyle: 'ieee' }).citeStyle, 'ieee');
  assert.equal(normalizePageSetup({ citeStyle: 'harvard' }).citeStyle, 'harvard');
  assert.equal(normalizePageSetup({ citeStyle: 'mla' }).citeStyle, 'apa');
});
