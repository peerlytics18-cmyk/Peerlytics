import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listTitles, previewSummary } from './previewSummary.js';
import { buildPrintHtml } from '../utils/printDocument.js';
import { JSDOM } from 'jsdom';

const { DOMParser } = new JSDOM('').window;
const S = (id, title, extra = {}) => ({ id, title, number: id, depth: 0, status: 'done', ownerId: 'a', ownerName: 'Sonam', ...extra });

test('each section is listed with its owner, status and words, and the total', () => {
  const sum = previewSummary(
    [S('1', 'Intro', { ownerId: 'me' }), S('2', 'Method', { status: 'review', ownerName: 'Kezang', ownerId: 'k' })],
    [{ id: '1', wordCount: 120 }, { id: '2', wordCount: 80 }],
    { uid: 'me' }
  );
  assert.equal(sum.count, 2);
  assert.equal(sum.words, 200);
  assert.deepEqual(sum.rows.map((r) => [r.title, r.owner, r.statusLabel, r.words]), [
    ['Intro', 'You', 'Done', 120],
    ['Method', 'Kezang', 'Needs review', 80],
  ]);
  assert.deepEqual(sum.warnings, ['“Method” is not marked Done.']);
});

test('warnings name empty, unfinished and unowned sections', () => {
  const sections = [
    S('1', 'Intro'),
    S('2', 'Method', { status: 'draft' }),
    S('3', 'Results', { status: 'writing', ownerId: null }),
    S('4', 'Discussion', { status: 'draft', ownerId: null }),
    S('5', 'Appendix', { status: 'draft' }),
    S('6', 'Notes', { status: 'draft' }),
  ];
  const sum = previewSummary(sections, [{ id: '1', wordCount: 5 }, { id: '3', wordCount: 9 }]);
  assert.deepEqual(sum.warnings, [
    '4 sections are empty: “Method”, “Discussion”, “Appendix” and 1 more.',
    '5 sections are not marked Done: “Method”, “Results”, “Discussion” and 2 more.',
    '2 sections have no owner.',
  ]);
});

test('a document without sections only counts its words', () => {
  assert.deepEqual(previewSummary([], [], { words: 42 }), { count: 0, words: 42, rows: [], warnings: [] });
  // One section: nothing to compare, so no warnings.
  assert.deepEqual(previewSummary([S('1', 'Only', { status: 'draft', ownerId: null })], [{ id: '1', wordCount: 0 }]).warnings, []);
});

test('title lists read naturally', () => {
  assert.equal(listTitles(['A']), '“A”');
  assert.equal(listTitles(['A', 'B']), '“A” and “B”');
  assert.equal(listTitles(['A', 'B', 'C']), '“A”, “B” and “C”');
});

test('the print page has the title, the document and A4 print rules, and escapes the title', () => {
  const page = buildPrintHtml({ title: 'Report <draft>', subtitle: 'ADS · Group 1', html: '<h1 data-tab-id="a">Intro</h1><p>Text</p>', dom: DOMParser });
  assert.match(page, /^<!DOCTYPE html>/);
  assert.match(page, /<title>Report &lt;draft&gt;<\/title>/);
  assert.match(page, /<p>ADS · Group 1<\/p>/);
  assert.match(page, /@page \{ size: 21cm 29\.7cm;/);
  assert.ok(page.includes('<main><h1 data-tab-id="a">Intro</h1><p>Text</p></main>'));
  assert.doesNotMatch(buildPrintHtml({ title: 'T', html: '', dom: DOMParser }), /<p><\/p>/);
});
