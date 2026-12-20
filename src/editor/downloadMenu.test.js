// PEER-68: one Download menu (Word, PDF, Print) in the document bar and the preview.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DOWNLOADS, PDF_HELP_KEY, pdfHelpSeen, rememberPdfHelp } from './exportDocument.js';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const menu = read('./DownloadMenu.jsx');
const preview = read('./MergePreview.jsx');
const panel = read('../components/WorkspacePanel.jsx');

test('the menu offers Word, PDF and Print, in that order', () => {
  assert.deepEqual(DOWNLOADS.map((d) => d.id), ['word', 'pdf', 'print']);
  for (const d of DOWNLOADS) assert.ok(d.label && d.hint, d.id);
});

test('the PDF card is remembered per browser, and storage errors are harmless', () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  assert.equal(pdfHelpSeen(storage), false);
  rememberPdfHelp(storage);
  assert.equal(box.get(PDF_HELP_KEY), '1');
  assert.equal(pdfHelpSeen(storage), true);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(pdfHelpSeen(broken), false);
  assert.doesNotThrow(() => rememberPdfHelp(broken));
});

test('the menu is a real menu button: keyboard, Escape and a tour target', () => {
  assert.match(menu, /aria-haspopup="menu"/);
  assert.match(menu, /role="menuitem"/);
  assert.match(menu, /e\.key === 'Escape'/);
  assert.match(menu, /e\.key === 'ArrowDown'/);
  assert.match(menu, /data-tour="doc-download"/);
  // The first PDF shows how to pick "Save as PDF" before the print window opens.
  assert.match(menu, /id === 'pdf' && !pdfHelpSeen\(\)/);
  assert.match(menu, /Save as PDF/);
});

test('the document bar and the preview share the same menu and the same downloads', () => {
  assert.match(panel, /<DownloadMenu onPick=\{downloadAs\}/);
  assert.match(panel, /onDownload=\{downloadAs\}/);
  assert.match(panel, /printWholeDocument\(/);
  assert.match(preview, /<DownloadMenu onPick=\{onDownload\}/);
  assert.doesNotMatch(preview, /printPage\(|Download Word/);
  assert.doesNotMatch(panel, /'Download Word'/);
});
