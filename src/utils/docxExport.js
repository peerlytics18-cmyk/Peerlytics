// Download a document as a Word file (.docx). The editor's HTML is read as a DOM tree and
// rebuilt with the `docx` library: headings, paragraphs, bold/italic/underline/strike,
// links, lists (nested), quotes, code, tables, text alignment and pictures. Pictures come in
// as `images` (src -> { data, type, width, height }), already PNG or JPEG: Word can't read the
// WebP the editor stores, so utils/docxImages.js converts them in the browser first.
// `docx` is loaded only when someone downloads, so it is not in the main bundle.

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

function alignmentOf(el, docx) {
  const m = /text-align\s*:\s*(left|center|right|justify)/i.exec(el.getAttribute?.('style') || '');
  return m ? docx.AlignmentType[ALIGN[m[1].toLowerCase()]] : undefined;
}

/** A picture as a Word image, or null when it wasn't converted (unsafe or unreadable). */
function imageRun(img, docx, images) {
  const found = images?.get(img.getAttribute('src') || '');
  if (!found) return null;
  const scale = Math.min(1, MAX_IMAGE_WIDTH / Math.max(1, found.width));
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
    if (tag === 'BR') { out.push(new docx.TextRun({ text: '', break: 1 })); continue; }
    if (tag === 'IMG') {
      const run = imageRun(child, docx, images);
      if (run) out.push(run);
      continue;
    }
    const s = { ...style };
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
    if (holder.textContent.trim() || holder.querySelector('img')) out.push(new docx.Paragraph({ children: runsOf(holder, docx, {}, ctx.images) }));
  };

  for (const node of root.childNodes) {
    const tag = node.nodeType === 1 ? node.tagName : null;
    if (!tag || !BLOCK_TAGS.has(tag)) {
      if (!SKIP.has(tag)) loose.push(node);
      continue;
    }
    flushLoose();
    const alignment = alignmentOf(node, docx);

    if (HEADINGS[tag]) {
      out.push(new docx.Paragraph({ heading: docx.HeadingLevel[HEADINGS[tag]], alignment, children: runsOf(node, docx, {}, ctx.images) }));
    } else if (tag === 'P' || tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE') {
      if (tag !== 'P' && hasBlockChild(node)) out.push(...blocksOf(node, docx, ctx, list));
      else out.push(new docx.Paragraph({ alignment, children: runsOf(node, docx, {}, ctx.images) }));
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
      out.push(new docx.Paragraph({ ...marker, alignment, children: runsOf(own, docx, {}, ctx.images) }));
      for (const sub of nested) {
        const holder = node.ownerDocument.createElement('div');
        holder.appendChild(sub.cloneNode(true));
        out.push(...blocksOf(holder, docx, ctx, where));
      }
    } else if (tag === 'BLOCKQUOTE') {
      const parts = hasBlockChild(node) ? [...node.children] : [node];
      for (const part of parts) {
        if (part.textContent.trim()) out.push(new docx.Paragraph({ indent: { left: 720 }, alignment: alignmentOf(part, docx), children: runsOf(part, docx, { italics: true }, ctx.images) }));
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

/**
 * Build the Word document from an HTML body element.
 * @param {typeof import('docx')} docx  the library (passed in so tests and the lazy load share this code)
 * @param {Element} body  e.g. new DOMParser().parseFromString(html, 'text/html').body
 * @param {{ title?: string, images?: Map<string, { data: Uint8Array, type: 'png'|'jpg', width: number, height: number }> }} [meta]
 */
export function buildDocx(docx, body, { title = '', images = new Map() } = {}) {
  const children = blocksOf(body, docx, { instance: 0, images });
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
    numbering: { config: [{ reference: NUMBERED, levels: decimal }] },
    sections: [{ children: children.length ? children : [new docx.Paragraph('')] }],
  });
}

/** Make the .docx in the browser and start the download. */
export async function downloadDocx({ html, name }) {
  const [docx, { convertImages }] = await Promise.all([import('docx'), import('./docxImages')]);
  const body = new DOMParser().parseFromString(String(html || ''), 'text/html').body;
  const images = await convertImages(body);
  const blob = await docx.Packer.toBlob(buildDocx(docx, body, { title: name, images }));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = docxFileName(name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
