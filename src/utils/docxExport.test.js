import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as docx from 'docx';
import { unzipSync, strFromU8 } from 'fflate';
import { buildDocx, docxFileName } from './docxExport.js';

/** Build the .docx for some HTML and return its main XML (word/document.xml). */
async function wordXml(html, meta) {
  const body = new JSDOM(`<body>${html}</body>`).window.document.body;
  const buf = await docx.Packer.toBuffer(buildDocx(docx, body, meta));
  const files = unzipSync(new Uint8Array(buf));
  assert.ok(files['word/document.xml'], 'a real Word package');
  return { xml: strFromU8(files['word/document.xml']), files };
}

const paragraphs = (xml) => xml.match(/<w:p>|<w:p [^>]*>/g)?.length ?? 0;

test('keeps headings, paragraphs and the text in order', async () => {
  const { xml } = await wordXml('<h1>Report</h1><p>First part.</p><h2>Method</h2><p>Second part.</p>');
  assert.match(xml, /w:val="Heading1"/);
  assert.match(xml, /w:val="Heading2"/);
  const order = ['Report', 'First part.', 'Method', 'Second part.'].map((t) => xml.indexOf(t));
  assert.ok(order.every((i) => i >= 0), 'all the text is there');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'in the same order');
});

test('keeps bold, italic, underline, strike-through and links', async () => {
  const { xml } = await wordXml('<p><strong>bold</strong> <em>italic</em> <u>under</u> <s>gone</s> <a href="https://example.org">site</a></p>');
  assert.match(xml, /<w:b\/>[\s\S]*bold/);
  assert.match(xml, /<w:i\/>[\s\S]*italic/);
  assert.match(xml, /<w:u w:val="single"\/>[\s\S]*under/);
  assert.match(xml, /<w:strike\/>[\s\S]*gone/);
  assert.match(xml, /<w:hyperlink[\s\S]*site/);
});

test('makes bullet and numbered lists, nested lists one level deeper', async () => {
  const { xml, files } = await wordXml('<ul><li>apple<ul><li>green</li></ul></li></ul><ol><li><p>one</p></li><li>two</li></ol>');
  assert.equal((xml.match(/<w:numPr>/g) || []).length, 4, 'every item is a list item');
  assert.match(xml, /<w:ilvl w:val="1"\/>[\s\S]*green/, 'nested item is one level in');
  assert.match(strFromU8(files['word/numbering.xml']), /w:val="decimal"/);
});

test('keeps tables, header cells bold, and text alignment', async () => {
  const { xml } = await wordXml('<table><tr><th>Name</th><th>Mark</th></tr><tr><td>Ann</td><td>8</td></tr></table><p style="text-align: center">Middle</p>');
  assert.match(xml, /<w:tbl>/);
  assert.equal((xml.match(/<w:tc>/g) || []).length, 4);
  assert.match(xml, /<w:b\/>[\s\S]*Name/);
  assert.match(xml, /<w:jc w:val="center"\/>[\s\S]*Middle/);
});

test('leaves pictures and scripts out, and an empty document still opens', async () => {
  const { xml } = await wordXml('<p>a<img src="https://evil.example/x.gif">b</p><script>alert(1)</script>');
  assert.doesNotMatch(xml, /evil\.example|alert/);
  assert.match(xml, /a<\/w:t>[\s\S]*b<\/w:t>/);
  const empty = await wordXml('');
  assert.ok(paragraphs(empty.xml) >= 1);
});

test('names the file after the document, safely', () => {
  assert.equal(docxFileName('Group report'), 'Group report.docx');
  assert.equal(docxFileName('a/b:c*?"<>|d'), 'a b c d.docx');
  assert.equal(docxFileName('Essay.docx'), 'Essay.docx');
  assert.equal(docxFileName('   '), 'Document.docx');
  assert.equal(docxFileName(undefined), 'Document.docx');
});
