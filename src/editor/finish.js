// The parts of a finished document that aren't typed in the text (PEER-48): the cover page, the
// contents list, the picture numbers, and (PEER-49) the numbered footnotes, the reference list
// and the drawn equations. Merge & Preview, printing and the Word file all use these on a parsed
// HTML body. Everything goes in as text, never as HTML; only MathML made by editor/math.js isn't.
import { citeReading, citeStyleOf, citeTextIn, insideLink, listedSources, normalizeRefs, referencePartsIn } from '../utils/citations.js';
import { renderMath } from './math.js';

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

/** Equations drawn as MathML. One that can't be read stays as its LaTeX text. */
function drawEquations(body) {
  for (const a of linksOf(body, 'eq')) {
    const latex = a.textContent;
    const alone = a.parentNode.tagName === 'P' && a.parentNode.textContent.trim() === latex.trim();
    const math = renderMath(latex, alone);
    const out = el(body.ownerDocument, 'span', 'doc-eq', math ? '' : latex);
    if (math) out.innerHTML = math; // made by Temml from text, see editor/math.js
    out.setAttribute('data-latex', latex);
    if (alone) a.parentNode.classList.add('doc-eq-block');
    a.replaceWith(out);
  }
}

const linksOf = (body, kind) => [...body.querySelectorAll('a[href^="#"]')].filter((a) => insideLink(a.getAttribute('href'))?.kind === kind);

/** Footnote marks become their number; a mark whose note is gone goes away. Returns the notes in order. */
function numberNotes(body, notes) {
  const out = [];
  for (const a of linksOf(body, 'fn')) {
    const text = notes[insideLink(a.getAttribute('href')).ids[0]];
    if (!text) {
      a.remove();
      continue;
    }
    out.push(text);
    const sup = el(body.ownerDocument, 'sup', 'doc-note');
    sup.setAttribute('data-note', String(out.length));
    const link = el(body.ownerDocument, 'a', '', String(out.length));
    link.setAttribute('href', `#doc-note-${out.length}`);
    sup.append(link);
    a.replaceWith(sup);
  }
  return out;
}

/**
 * Citations of sources that still exist point at their entry and are written in the document's
 * style (PEER-57), keeping whether they read as part of the sentence and their page. Returns the
 * cited sources and their ids in the order they are first cited.
 */
function linkCitations(body, sources, style) {
  const cited = {};
  const order = [];
  const number = (id) => order.indexOf(id) + 1;
  for (const a of linksOf(body, 'cite')) {
    const ids = insideLink(a.getAttribute('href')).ids.filter((id) => sources[id]);
    for (const id of ids) {
      cited[id] = sources[id];
      if (!order.includes(id)) order.push(id);
    }
    if (ids.length) {
      a.textContent = citeTextIn(style, ids.map((id) => [id, sources[id]]), { ...citeReading(a.textContent), number });
      a.setAttribute('href', `#doc-src-${ids[0]}`);
      a.className = 'doc-cite';
      a.removeAttribute('target');
    } else a.replaceWith(...a.childNodes);
  }
  return { cited, order };
}

/**
 * Everything that is worked out at the end: equations, picture numbers, footnotes and the
 * reference list (only the sources that are cited). `footnotes`: 'list' puts them at the end;
 * 'word' leaves them to Word. Returns the footnote texts in order.
 */
export function finishBody(body, { setup, refs = null, footnotes = 'list' }) {
  const doc = body.ownerDocument;
  const { sources, notes } = normalizeRefs(refs);
  drawEquations(body);
  numberFigures(body);
  const texts = numberNotes(body, notes);
  const style = citeStyleOf(setup.citeStyle);
  const linked = linkCitations(body, sources, style);
  const cited = listedSources(linked.cited, style, linked.order);
  if (texts.length && footnotes === 'list') {
    body.append(el(doc, 'h1', 'doc-end', 'Notes'));
    texts.forEach((text, i) => {
      const p = el(doc, 'p', 'doc-note-text', `${i + 1}. ${text}`);
      p.id = `doc-note-${i + 1}`;
      body.append(p);
    });
  }
  if (cited.length) {
    const title = el(doc, 'h1', 'doc-end', 'References');
    if (setup.style === 'apa') title.setAttribute('data-page-break', 'true');
    body.append(title);
    cited.forEach(([id, source], i) => {
      const p = el(doc, 'p', style === 'ieee' ? 'doc-ref doc-ref-num' : 'doc-ref');
      p.id = `doc-src-${id}`;
      if (style === 'ieee') p.append(doc.createTextNode(`[${i + 1}] `));
      for (const part of referencePartsIn(source, style)) {
        const node = part.href ? el(doc, 'a', '', part.text) : part.italic ? el(doc, 'em', '', part.text) : doc.createTextNode(part.text);
        if (part.href) {
          node.setAttribute('href', part.href);
          node.setAttribute('target', '_blank');
          node.setAttribute('rel', 'noopener noreferrer nofollow');
        }
        p.append(node);
      }
      body.append(p);
    });
  }
  return texts;
}

/** A click on a link to a place inside the finished document goes there; the address stays. */
export function followInside(event, root) {
  const id = event.target.closest?.('a[href^="#"]')?.getAttribute('href').slice(1);
  if (!id) return;
  event.preventDefault();
  root?.querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
export function finishHtml(html, { setup, title = '', refs = null, dom = globalThis.DOMParser } = {}) {
  const body = new dom().parseFromString(`<body>${html || ''}</body>`, 'text/html').body;
  const doc = body.ownerDocument;
  finishBody(body, { setup, refs });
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
