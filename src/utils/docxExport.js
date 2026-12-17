// Download a document as a Word file (.docx). The editor's HTML is read as a DOM tree and
// rebuilt with the `docx` library: headings, paragraphs, bold/italic/underline/strike,
// links, lists (nested), quotes, code, tables, text alignment and pictures. Pictures come in
// as `images` (src -> { data, type, width, height }), already PNG or JPEG: Word can't read the
// WebP the editor stores, so utils/docxImages.js converts them in the browser first.
// `docx` is loaded only when someone downloads, so it is not in the main bundle.

import { safeFontFamily } from '../editor/blockStyle.js';
import { coverLines, finishBody, listHeadings } from '../editor/finish.js';
import { hasMath, loadMath } from '../editor/math.js';
import { wordMath } from './docxMath.js';
import { PLACES, hasSlots, headerFooterSlots, normalizePageSetup, pageSize } from './pageSetup.js';

const HEADINGS = { H1: 'HEADING_1', H2: 'HEADING_2', H3: 'HEADING_3', H4: 'HEADING_4', H5: 'HEADING_5', H6: 'HEADING_6' };
const ALIGN = { left: 'LEFT', center: 'CENTER', right: 'RIGHT', justify: 'JUSTIFIED' };
const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR', 'SECTION', 'ARTICLE']);
const NUMBERED = 'peerlytics-numbered';
// Pictures wider than the page are scaled down to it (pixels at 96 dpi, inside A4 margins).
export const MAX_IMAGE_WIDTH = 600;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'SVG', 'svg']);

/** A file name Windows, macOS and phones all accept, ending in .docx. */
export function docxFileName(name) {
  const base = String(name || '')
    .replace(/\.docx$/i, '')
    .split('')
    .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${base || 'Document'}.docx`;
}

// The editor's paragraph and text styles (editor/blockStyle.js) read from the style attribute.
const styleOf = (el) =>
  Object.fromEntries(
    (el.getAttribute?.('style') || '').split(';').map((d) => d.split(/:(.*)/s).map((s) => s?.trim())).filter(([k, v]) => k && v).map(([k, v]) => [k.toLowerCase(), v])
  );
const twips = (value) => {
  const m = /^(\d+(?:\.\d+)?)pt$/.exec(value || '');
  return m ? Math.round(Number(m[1]) * 20) : undefined;
};

/** Alignment, spacing, indent and page break of a paragraph. */
function paragraphStyle(el, docx) {
  const css = styleOf(el);
  const align = ALIGN[(css['text-align'] || '').toLowerCase()];
  const lines = /^\d(\.\d+)?$/.test(css['line-height'] || '') ? Number(css['line-height']) : null;
  const spacing = {
    ...(lines ? { line: Math.round(lines * 240), lineRule: docx.LineRuleType.AUTO } : {}),
    ...(twips(css['margin-top']) !== undefined ? { before: twips(css['margin-top']) } : {}),
    ...(twips(css['margin-bottom']) !== undefined ? { after: twips(css['margin-bottom']) } : {}),
  };
  const left = twips(css['margin-left']);
  return {
    ...(align ? { alignment: docx.AlignmentType[align] } : {}),
    ...(Object.keys(spacing).length ? { spacing } : {}),
    ...(left ? { indent: { left } } : {}),
    ...(el.getAttribute?.('data-page-break') === 'true' ? { pageBreakBefore: true } : {}),
  };
}

/** "#c5221f", "#abc" or "rgb(1, 2, 3)" as Word's RRGGBB. */
function wordColor(value) {
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(value || '')?.[1];
  if (hex) return hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const rgb = /^rgba?\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})/.exec(value || '');
  return rgb ? rgb.slice(1).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('') : null;
}

/** Colour, size and font of a piece of text. */
function textStyle(el) {
  const css = styleOf(el);
  const color = wordColor(css.color);
  const size = twips(css['font-size']);
  const font = safeFontFamily(css['font-family']);
  return { ...(color ? { color } : {}), ...(size ? { size: size / 10 } : {}), ...(font ? { font } : {}) };
}

/** A picture as a Word image, or null when it wasn't converted (unsafe or unreadable). */
function imageRun(img, docx, images) {
  const found = images?.get(img.getAttribute('src') || '');
  if (!found) return null;
  const share = { 25: 0.25, 50: 0.5, 75: 0.75 }[img.getAttribute('data-width')];
  const scale = share ? (MAX_IMAGE_WIDTH * share) / Math.max(1, found.width) : Math.min(1, MAX_IMAGE_WIDTH / Math.max(1, found.width));
  const alt = (img.getAttribute('alt') || '').slice(0, 200);
  return new docx.ImageRun({
    type: found.type,
    data: found.data,
    transformation: { width: Math.round(found.width * scale), height: Math.round(found.height * scale) },
    altText: { title: alt || 'Picture', description: alt || 'Picture', name: alt || 'Picture' },
  });
}

/** The text runs inside one block, carrying bold/italic/... down from the parents. */
function runsOf(node, docx, style = {}, images = null) {
  const out = [];
  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      const text = child.textContent.replace(/\s+/g, ' ');
      if (text) out.push(new docx.TextRun({ text, ...style }));
      continue;
    }
    if (child.nodeType !== 1) continue;
    const tag = child.tagName;
    if (BLOCK_TAGS.has(tag) || SKIP.has(tag)) continue;
    const note = Number(child.getAttribute('data-note'));
    if (note) { out.push(new docx.FootnoteReferenceRun(note)); continue; }
    if (child.hasAttribute('data-latex')) {
      const math = wordMath(child.querySelector('math'), docx);
      out.push(math || new docx.TextRun({ text: child.getAttribute('data-latex'), ...style }));
      continue;
    }
    if (tag === 'BR') { out.push(new docx.TextRun({ text: '', break: 1 })); continue; }
    if (tag === 'IMG') {
      const run = imageRun(child, docx, images);
      if (run) out.push(run);
      continue;
    }
    const s = { ...style, ...(tag === 'SPAN' ? textStyle(child) : {}) };
    if (tag === 'STRONG' || tag === 'B') s.bold = true;
    if (tag === 'EM' || tag === 'I') s.italics = true;
    if (tag === 'U') s.underline = {};
    if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') s.strike = true;
    if (tag === 'SUB') s.subScript = true;
    if (tag === 'SUP') s.superScript = true;
    if (tag === 'MARK') s.highlight = 'yellow';
    if (tag === 'CODE') s.font = 'Consolas';
    const href = tag === 'A' ? child.getAttribute('href') || '' : '';
    if (/^(https?:|mailto:)/i.test(href)) {
      out.push(new docx.ExternalHyperlink({ link: href, children: runsOf(child, docx, { ...s, style: 'Hyperlink' }, images) }));
    } else {
      out.push(...runsOf(child, docx, s, images));
    }
  }
  return out;
}

function hasBlockChild(el) {
  return [...el.children].some((c) => BLOCK_TAGS.has(c.tagName));
}

/**
 * Turn the children of `root` (an element of a parsed HTML document) into docx blocks.
 * `ctx.instance` counts numbered lists, so each one starts again at 1.
 */
function blocksOf(root, docx, ctx, list = null) {
  const out = [];
  const loose = [];
  const flushLoose = () => {
    if (!loose.length) return;
    const holder = root.ownerDocument.createElement('p');
    loose.splice(0).forEach((n) => holder.appendChild(n.cloneNode(true)));
    const img = holder.querySelector('img');
    const place = { left: 'LEFT', right: 'RIGHT' }[img?.getAttribute('data-align')] || 'CENTER';
    if (holder.textContent.trim() || img) out.push(new docx.Paragraph({ ...(img ? { alignment: docx.AlignmentType[place], keepNext: img.hasAttribute('data-caption') } : {}), children: runsOf(holder, docx, {}, ctx.images) }));
  };

  for (const node of root.childNodes) {
    const tag = node.nodeType === 1 ? node.tagName : null;
    if (!tag || !BLOCK_TAGS.has(tag)) {
      if (!SKIP.has(tag)) loose.push(node);
      continue;
    }
    flushLoose();
    const look = paragraphStyle(node, docx);
    // APA: the first line of every paragraph of the text itself is indented.
    if (ctx.apa && tag === 'P' && root === ctx.root && !/\bdoc-/.test(node.className)) look.indent = { ...look.indent, firstLine: 720 };
    if (node.classList.contains('doc-ref')) look.indent = { left: 720, hanging: 720 };
    if (node.classList.contains('doc-eq-block')) look.alignment = docx.AlignmentType.CENTER;

    if (HEADINGS[tag]) {
      out.push(new docx.Paragraph({ heading: docx.HeadingLevel[HEADINGS[tag]], ...look, children: runsOf(node, docx, {}, ctx.images) }));
    } else if (tag === 'P' || tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE') {
      if (tag !== 'P' && hasBlockChild(node)) out.push(...blocksOf(node, docx, ctx, list));
      else out.push(new docx.Paragraph({ ...look, children: runsOf(node, docx, {}, ctx.images) }));
    } else if (tag === 'UL' || tag === 'OL') {
      const level = list ? Math.min(list.level + 1, 8) : 0;
      const numbered = tag === 'OL' ? { instance: (ctx.instance += 1) } : null;
      out.push(...blocksOf(node, docx, ctx, { level, numbered }));
    } else if (tag === 'LI') {
      const where = list || { level: 0, numbered: null };
      const marker = where.numbered
        ? { numbering: { reference: NUMBERED, level: where.level, instance: where.numbered.instance } }
        : { bullet: { level: where.level } };
      const own = node.ownerDocument.createElement('p');
      const nested = [];
      for (const c of node.childNodes) {
        if (c.nodeType === 1 && (c.tagName === 'UL' || c.tagName === 'OL')) nested.push(c);
        else if (c.nodeType === 1 && c.tagName === 'P') c.childNodes.forEach((g) => own.appendChild(g.cloneNode(true)));
        else own.appendChild(c.cloneNode(true));
      }
      // The text's own paragraph sets the look; the list decides the indent.
      const { indent: _indent, pageBreakBefore: _break, ...itemLook } = paragraphStyle([...node.children].find((c) => c.tagName === 'P') || node, docx);
      out.push(new docx.Paragraph({ ...marker, ...itemLook, children: runsOf(own, docx, {}, ctx.images) }));
      for (const sub of nested) {
        const holder = node.ownerDocument.createElement('div');
        holder.appendChild(sub.cloneNode(true));
        out.push(...blocksOf(holder, docx, ctx, where));
      }
    } else if (tag === 'BLOCKQUOTE') {
      const parts = hasBlockChild(node) ? [...node.children] : [node];
      for (const part of parts) {
        if (part.textContent.trim()) out.push(new docx.Paragraph({ ...paragraphStyle(part, docx), indent: { left: 720 }, children: runsOf(part, docx, { italics: true }, ctx.images) }));
      }
    } else if (tag === 'PRE') {
      const lines = node.textContent.replace(/\n$/, '').split('\n');
      for (const line of lines) out.push(new docx.Paragraph({ children: [new docx.TextRun({ text: line, font: 'Consolas' })] }));
    } else if (tag === 'HR') {
      out.push(new docx.Paragraph({ border: { bottom: { style: docx.BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } }, children: [] }));
    } else if (tag === 'TABLE') {
      const rows = [...node.querySelectorAll('tr')].filter((tr) => tr.closest('table') === node);
      const tableRows = rows
        .map((tr) => [...tr.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH'))
        .filter((cells) => cells.length)
        .map((cells) => new docx.TableRow({
          children: cells.map((cell) => {
            const inner = hasBlockChild(cell) ? blocksOf(cell, docx, ctx) : [new docx.Paragraph({ children: runsOf(cell, docx, cell.tagName === 'TH' ? { bold: true } : {}, ctx.images) })];
            return new docx.TableCell({
              columnSpan: Number(cell.getAttribute('colspan')) || undefined,
              rowSpan: Number(cell.getAttribute('rowspan')) || undefined,
              children: inner.length ? inner : [new docx.Paragraph('')],
            });
          }),
        }));
      if (tableRows.length) out.push(new docx.Table({ width: { size: 100, type: docx.WidthType.PERCENTAGE }, rows: tableRows }), new docx.Paragraph(''));
    }
  }
  flushLoose();
  return out;
}

const NORMAL_STYLES = {
  document: { run: { font: 'Arial', size: 22 }, paragraph: { spacing: { line: 360, after: 165 } } },
  ...Object.fromEntries([40, 32, 26].map((size, i) => [`heading${i + 1}`, { run: { font: 'Arial', size, bold: true, color: '202124' }, paragraph: { spacing: { before: 240, after: 120 } } }])),
};
/** APA 7: Times New Roman 12, double spaced; headings bold, the first centred, the third italic. */
const apaStyles = (docx) => {
  const font = { font: 'Times New Roman', size: 24 };
  const paragraph = { spacing: { line: 480, before: 0, after: 0 } };
  const heading = (more, place) => ({ run: { ...font, bold: true, color: '000000', ...more }, paragraph: { ...paragraph, ...place } });
  return {
    document: { run: font, paragraph },
    heading1: heading({}, { alignment: docx.AlignmentType.CENTER }),
    heading2: heading({}, {}),
    heading3: heading({ italics: true }, {}),
  };
};

/** The cover page and the contents list, each followed by a new page. */
function frontOf(docx, body, setup, title) {
  const out = [];
  const newPage = () => new docx.Paragraph({ children: [new docx.PageBreak()] });
  if (setup.cover.on) {
    coverLines(setup.cover, title).forEach(({ kind, text }, i) => {
      const style = kind === 'title' ? { bold: true, size: setup.style === 'apa' ? 24 : 52 } : {};
      out.push(new docx.Paragraph({ alignment: docx.AlignmentType.CENTER, spacing: { before: i ? 120 : 4200, after: kind === 'title' ? 480 : 120 }, children: [new docx.TextRun({ text, ...style })] }));
    });
    out.push(newPage());
  }
  if (setup.toc && listHeadings(body).length) {
    out.push(new docx.Paragraph({ children: [new docx.TextRun({ text: 'Contents', bold: true, size: setup.style === 'apa' ? 24 : 32 })] }));
    // A real Word contents list: Word fills in the page numbers when the file opens.
    out.push(new docx.TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-3' }), newPage());
  }
  return out;
}

const cm = (n) => Math.round((n / 2.54) * 1440);

/** Paper, margins, header and footer of the Word document (utils/pageSetup.js). */
function pageOf(docx, setup) {
  const { w, h } = pageSize(setup);
  const m = setup.margins;
  const width = cm(w - m.left - m.right);
  const slots = headerFooterSlots(setup);
  const runs = (parts) =>
    parts.map((p) => new docx.TextRun({ size: 18, color: '555555', ...(typeof p === 'string' ? { text: p } : { children: [p.field === 'page' ? docx.PageNumber.CURRENT : docx.PageNumber.TOTAL_PAGES] }) }));
  // Left, centre and right on one line, as Word does it: with tab stops.
  const lineOf = (where) =>
    new docx.Paragraph({
      spacing: { line: 240, after: 0 },
      tabStops: [{ type: docx.TabStopType.CENTER, position: Math.round(width / 2) }, { type: docx.TabStopType.RIGHT, position: width }],
      children: PLACES.flatMap((place, i) => [...(i ? [new docx.TextRun({ children: [new docx.Tab()] })] : []), ...runs(slots[where][place])]),
    });
  const out = {
    properties: {
      titlePage: setup.skipFirst,
      page: {
        // docx turns the sheet itself, so it gets the upright size.
        size: { width: cm(Math.min(w, h)), height: cm(Math.max(w, h)), orientation: setup.landscape ? docx.PageOrientation.LANDSCAPE : docx.PageOrientation.PORTRAIT },
        margin: { top: cm(m.top), right: cm(m.right), bottom: cm(m.bottom), left: cm(m.left), header: cm(m.top / 2), footer: cm(m.bottom / 2) },
      },
    },
  };
  if (hasSlots(slots.header)) out.headers = { default: new docx.Header({ children: [lineOf('header')] }) };
  if (hasSlots(slots.footer)) out.footers = { default: new docx.Footer({ children: [lineOf('footer')] }) };
  return out;
}

/**
 * Build the Word document from an HTML body element.
 * @param {typeof import('docx')} docx  the library (passed in so tests and the lazy load share this code)
 * @param {Element} body  e.g. new DOMParser().parseFromString(html, 'text/html').body
 * @param {{ title?: string, images?: Map<string, { data: Uint8Array, type: 'png'|'jpg', width: number, height: number }>, pageSetup?: object, refs?: object }} [meta]
 */
export function buildDocx(docx, body, { title = '', images = new Map(), pageSetup = null, refs = null } = {}) {
  const setup = normalizePageSetup(pageSetup);
  const apa = setup.style === 'apa';
  const notes = finishBody(body, { setup, refs, footnotes: 'word' });
  const children = [...frontOf(docx, body, setup, title), ...blocksOf(body, docx, { instance: 0, images, apa, root: body })];
  const decimal = Array.from({ length: 9 }, (_, level) => ({
    level,
    format: docx.LevelFormat.DECIMAL,
    text: `%${level + 1}.`,
    alignment: docx.AlignmentType.START,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));
  return new docx.Document({
    title: title || undefined,
    creator: 'Peerlytics',
    ...(setup.toc ? { features: { updateFields: true } } : {}),
    ...(notes.length ? { footnotes: Object.fromEntries(notes.map((text, i) => [i + 1, { children: [new docx.Paragraph({ children: [new docx.TextRun({ text: ` ${text}`, size: 18 })], spacing: { line: 240, after: 0 } })] }])) } : {}),
    numbering: { config: [{ reference: NUMBERED, levels: decimal }] },
    styles: {
      default: {
        ...(apa ? apaStyles(docx) : NORMAL_STYLES),
      },
    },
    sections: [{ ...pageOf(docx, setup), children: children.length ? children : [new docx.Paragraph('')] }],
  });
}

/** Make the .docx in the browser and start the download. */
export async function downloadDocx({ html, name, pageSetup, refs }) {
  const [docx, { convertImages }] = await Promise.all([import('docx'), import('./docxImages'), hasMath(html) ? loadMath().catch(() => {}) : null]);
  const body = new DOMParser().parseFromString(String(html || ''), 'text/html').body;
  const images = await convertImages(body);
  const blob = await docx.Packer.toBlob(buildDocx(docx, body, { title: name, images, pageSetup, refs }));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = docxFileName(name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
