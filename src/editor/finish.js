// The parts of a finished document that aren't typed in the text (PEER-48): the cover page, the
// contents list and the picture numbers. Merge & Preview, printing and the Word file all use
// these on a parsed HTML body. Everything goes in as text, never as HTML.

const el = (doc, tag, className, text) => {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

/** The lines of the cover page, in order: [{ kind, text }]. Members may be one per line or comma. */
export function coverLines(cover, fallbackTitle = '') {
  return [
    { kind: 'title', text: cover.title.trim() || fallbackTitle },
    { kind: 'module', text: cover.module.trim() },
    { kind: 'members', text: cover.members.trim() },
    { kind: 'date', text: cover.date.trim() },
  ].filter((l) => l.text);
}

/** Give captioned pictures "Figure 1. ..." below them, counted through the whole document. */
export function numberFigures(body) {
  let n = 0;
  for (const img of body.querySelectorAll('img[data-caption]')) {
    n += 1;
    const caption = el(body.ownerDocument, 'p', 'doc-caption', `Figure ${n}. ${img.getAttribute('data-caption')}`);
    const align = img.getAttribute('data-align') || 'center';
    caption.setAttribute('style', `text-align: ${align === 'left' || align === 'right' ? align : 'center'}`);
    img.after(caption);
  }
  return n;
}

/** The headings for the contents list, each given an id: [{ id, level, text }]. */
export function listHeadings(body) {
  return [...body.querySelectorAll('h1, h2, h3')]
    .filter((h) => h.textContent.trim())
    .map((h, i) => {
      h.id = `doc-h${i + 1}`;
      return { id: h.id, level: Number(h.tagName[1]), text: h.textContent.trim() };
    });
}

/** Cover page, title and contents list put before the text. `html` must already be sanitised. */
export function finishHtml(html, { setup, title = '', dom = globalThis.DOMParser } = {}) {
  const body = new dom().parseFromString(`<body>${html || ''}</body>`, 'text/html').body;
  const doc = body.ownerDocument;
  numberFigures(body);
  const front = [];
  if (setup.cover.on) {
    const cover = el(doc, 'section', 'doc-cover');
    for (const { kind, text } of coverLines(setup.cover, title)) cover.append(el(doc, kind === 'title' ? 'h1' : 'p', `doc-cover-${kind}`, text));
    front.push(cover);
  }
  const headings = setup.toc ? listHeadings(body) : [];
  if (headings.length) {
    const toc = el(doc, 'nav', 'doc-toc');
    toc.append(el(doc, 'h2', '', 'Contents'));
    for (const h of headings) {
      const row = el(doc, 'p', `doc-toc-${h.level}`);
      const link = el(doc, 'a', '', h.text);
      link.setAttribute('href', `#${h.id}`);
      row.append(link);
      toc.append(row);
    }
    front.push(toc);
  }
  return { front: front.map((n) => n.outerHTML).join(''), html: body.innerHTML };
}
