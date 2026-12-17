import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as docx from 'docx';
import { unzipSync, strFromU8 } from 'fflate';
import { loadMath } from '../editor/math.js';
import { buildDocx, docxFileName, MAX_IMAGE_WIDTH } from './docxExport.js';
import { convertImages, imageSources, wordImageType } from './docxImages.js';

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

test('leaves outside pictures and scripts out, and an empty document still opens', async () => {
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

// The smallest valid PNG (1x1), standing in for what the browser's canvas makes.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const WEBP_SRC = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';

test('pictures go into the Word file as images, scaled to the page, with their description', async () => {
  const images = new Map([
    [WEBP_SRC, { data: PNG, type: 'png', width: 1200, height: 600 }],
  ]);
  const { xml, files } = await wordXml(`<p>Before</p><img src="${WEBP_SRC}" alt="River map"><p>After <img src="${WEBP_SRC}" alt="small"></p>`, { images });
  const media = Object.keys(files).filter((f) => f.startsWith('word/media/'));
  assert.ok(media.length >= 1, 'the picture is in the package');
  assert.match(xml, /<w:drawing>/);
  assert.match(xml, /descr="River map"/);
  // 1200 px wide is scaled to the page width, keeping its shape (EMU: 9525 per pixel).
  assert.match(xml, new RegExp(`cx="${MAX_IMAGE_WIDTH * 9525}" cy="${(MAX_IMAGE_WIDTH / 2) * 9525}"`));
  assert.ok(xml.indexOf('Before') < xml.indexOf('River map') && xml.indexOf('River map') < xml.indexOf('After'));
});

test('a picture that could not be converted is left out, the text stays', async () => {
  const { xml } = await wordXml(`<p>Text <img src="${WEBP_SRC}" alt="lost"> more</p>`, { images: new Map() });
  assert.doesNotMatch(xml, /<w:drawing>/);
  assert.match(xml, /Text/);
});

test('only safe data: pictures are converted, each once, and failures are skipped', async () => {
  const body = new JSDOM(
    `<body><img src="${WEBP_SRC}"><img src="${WEBP_SRC}"><img src="https://evil.example/x.png"><img src="data:image/svg+xml;base64,PHN2Zz4="><img src="data:image/jpeg;base64,/9j/4AAQ"></body>`
  ).window.document.body;
  assert.deepEqual(imageSources(body), [WEBP_SRC, 'data:image/jpeg;base64,/9j/4AAQ']);
  assert.equal(wordImageType(WEBP_SRC), 'png');
  assert.equal(wordImageType('data:image/jpeg;base64,/9j/'), 'jpg');
  const seen = [];
  const images = await convertImages(body, async (src) => {
    seen.push(src);
    if (src.startsWith('data:image/jpeg')) throw new Error('broken');
    return { data: PNG, type: 'png', width: 1, height: 1 };
  });
  assert.deepEqual(seen, [WEBP_SRC, 'data:image/jpeg;base64,/9j/4AAQ']);
  assert.deepEqual([...images.keys()], [WEBP_SRC]);
});

test('PEER-47: fonts, sizes, colours, spacing, indents and page breaks reach Word', async () => {
  const { xml } = await wordXml(
    '<p style="line-height: 2; margin-top: 12pt; margin-bottom: 0pt; margin-left: 72pt" data-page-break="true"><span style="color: rgb(197, 34, 31); font-size: 14pt; font-family: &quot;Times New Roman&quot;, serif">styled</span></p>'
  );
  assert.match(xml, /<w:pageBreakBefore\/>/);
  assert.match(xml, /<w:spacing [^>]*w:before="240"/);
  assert.match(xml, /<w:spacing [^>]*w:line="480"/);
  assert.match(xml, /<w:ind [^>]*w:left="1440"/);
  assert.match(xml, /w:ascii="Times New Roman"/);
  assert.match(xml, /<w:color w:val="c5221f"\/>/i);
  assert.match(xml, /<w:sz w:val="28"\/>/);
});

test('PEER-47: paper, margins, header, footer and page numbers reach Word', async () => {
  const { xml, files } = await wordXml('<p>x</p>', {
    pageSetup: { paper: 'a4', landscape: true, margins: { top: 2.54, right: 1.27, bottom: 2.54, left: 5 }, header: 'CTE101 & more', numbers: 'footer', numberAlign: 'right', numberFormat: 'page-n-of-total', skipFirst: true },
  });
  assert.match(xml, /<w:pgSz [^>]*w:w="16838"[^>]*w:h="11906"[^>]*w:orient="landscape"/);
  assert.match(xml, /<w:pgMar [^>]*w:right="720"/);
  assert.match(xml, /<w:titlePg\/>/);
  const parts = Object.entries(files).filter(([n]) => /word\/(header|footer)\d*\.xml$/.test(n)).map(([n, f]) => [n, strFromU8(f)]);
  assert.match(parts.find(([n]) => n.includes('header'))[1], /CTE101 &amp; more/);
  const footer = parts.find(([n]) => n.includes('footer'))[1];
  assert.match(footer, /PAGE<\/w:instrText>/);
  assert.match(footer, /NUMPAGES<\/w:instrText>/);
});

test('PEER-48: APA, cover page, contents and figure captions reach Word', async () => {
  const PIC = 'data:image/png;base64,iVBORw0KGgo=';
  const images = new Map([[PIC, { data: new Uint8Array([1]), type: 'png', width: 1200, height: 600 }]]);
  const { xml, files } = await wordXml(`<h1>Intro</h1><p>Text</p><img src="${PIC}" data-width="50" data-align="right" data-caption="Rain">`, {
    images, title: 'File', pageSetup: { style: 'apa', toc: true, cover: { on: true, title: 'Rivers', members: 'Ann, Bo' } },
  });
  const order = ['Rivers', 'Ann, Bo', 'TOC ', 'Intro', 'Figure 1. Rain'].map((t) => xml.indexOf(t));
  assert.ok(order.every((n, i) => n > 0 && (!i || n > order[i - 1])), String(order));
  assert.match(xml, /<w:ind [^>]*w:firstLine="720"/);
  assert.match(xml, new RegExp(`cx="${300 * 9525}"`), 'half the page wide');
  assert.match(strFromU8(files['word/styles.xml']), /Times New Roman/);
});

test('PEER-49: footnotes, equations and references reach Word', async () => {
  await loadMath();
  const refs = { sources: { aaaaaa: { type: 'book', authors: 'Dorji, Karma', year: '2023', title: 'Rain' } }, notes: { dddddd: 'See page 4' } };
  const { xml, files } = await wordXml(
    '<p>Text<a href="#fn-dddddd">*</a> <a href="#cite-aaaaaa">(Dorji, 2023)</a> <a href="#eq-ffffff">\\bar{x}=\\frac{a^{2}}{\\sqrt{b}}</a></p><p><a href="#eq-gggggg">\\begin{matrix}1\\end{matrix}</a></p>',
    { refs }
  );
  assert.match(xml, /<w:footnoteReference w:id="1"\/>/);
  assert.match(strFromU8(files['word/footnotes.xml']), /See page 4/);
  assert.match(xml, /<m:oMath>[\s\S]*x\u0305[\s\S]*<m:f>[\s\S]*<m:sSup>[\s\S]*<m:rad>/);
  assert.ok(xml.includes('\\begin{matrix}1\\end{matrix}'), 'a matrix stays as text');
  assert.match(xml, />\(Dorji, 2023\)</);
  assert.match(xml, /<w:ind w:left="720" w:hanging="720"\/>[\s\S]*Dorji, K\. \(2023\)\. [\s\S]*<w:i\/>[\s\S]*Rain\./);
  assert.ok(!xml.includes('>*<'));
});
