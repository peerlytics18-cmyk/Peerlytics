// PEER-47: a document's page: paper, margins, header, footer and page numbers. Kept on the file
// (groups/{g}/files/{f}.pageSetup), one for the whole document, and used by the editor, Merge &
// Preview, printing and the Word file. What is stored is never trusted: normalizePageSetup().
export const PAPER = {
  a4: { label: 'A4 (21 × 29.7 cm)', w: 21, h: 29.7 },
  letter: { label: 'Letter (21.6 × 27.9 cm)', w: 21.59, h: 27.94 },
  a5: { label: 'A5 (14.8 × 21 cm)', w: 14.8, h: 21 },
};
export const MIN_MARGIN = 1;
export const MAX_MARGIN = 5;
export const MARGIN_PRESETS = [
  { id: 'normal', label: 'Normal', margins: { top: 2.54, right: 2.54, bottom: 2.54, left: 2.54 } },
  { id: 'narrow', label: 'Narrow', margins: { top: 1.27, right: 1.27, bottom: 1.27, left: 1.27 } },
  { id: 'moderate', label: 'Moderate', margins: { top: 2.54, right: 1.91, bottom: 2.54, left: 1.91 } },
  { id: 'wide', label: 'Wide', margins: { top: 2.54, right: 5, bottom: 2.54, left: 5 } },
];
export const MAX_HEADER_TEXT = 120;
export const MAX_COVER_TEXT = 300;
export const COVER_FIELDS = ['title', 'module', 'members', 'date'];
export const PLACES = ['left', 'center', 'right'];
export const NUMBER_FORMATS = { n: '1', 'page-n': 'Page 1', 'n-of-total': '1 of 5', 'page-n-of-total': 'Page 1 of 5' };

export const DEFAULT_PAGE_SETUP = Object.freeze({
  paper: 'a4',
  landscape: false,
  margins: MARGIN_PRESETS[0].margins,
  header: '',
  headerAlign: 'left',
  footer: '',
  footerAlign: 'left',
  numbers: 'none', // 'none' | 'header' | 'footer'
  numberAlign: 'center',
  numberFormat: 'n',
  skipFirst: false,
  style: 'normal', // 'normal' | 'apa' (PEER-48): the look of the whole text, see textStyleOf()
  toc: false, // a contents list before the text
  citeStyle: 'apa', // 'apa' | 'harvard' | 'ieee' (PEER-57): citations and the reference list
  cover: Object.freeze({ on: false, title: '', module: '', members: '', date: '' }),
});

/** What the APA button sets (APA 7, student paper); the rest of the setup stays. */
export const APA_SETUP = Object.freeze({ style: 'apa', margins: MARGIN_PRESETS[0].margins, numbers: 'header', numberAlign: 'right', numberFormat: 'n', skipFirst: false });

/** The setup with APA switched on, or off again. Off also drops APA's page number. */
export function toggleApa(raw) {
  const setup = normalizePageSetup(raw);
  if (setup.style !== 'apa') return { ...setup, ...APA_SETUP };
  const apaNumber = setup.numbers === 'header' && setup.numberAlign === 'right' && setup.numberFormat === 'n';
  return { ...setup, style: 'normal', ...(apaNumber ? { numbers: 'none', numberAlign: 'center' } : {}) };
}

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
// Control characters would break the printed page's CSS text and the Word file.
const line = (value, max = MAX_HEADER_TEXT) =>
  [...String(typeof value === 'string' ? value : '')].map((c) => (c.codePointAt(0) < 32 || c.codePointAt(0) === 127 ? ' ' : c)).join('').slice(0, max);

export function normalizePageSetup(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_PAGE_SETUP;
  const margin = (side) => {
    const n = Number(r.margins?.[side]);
    return r.margins?.[side] != null && Number.isFinite(n) ? Math.round(Math.min(MAX_MARGIN, Math.max(MIN_MARGIN, n)) * 100) / 100 : d.margins[side];
  };
  return {
    paper: pick(r.paper, Object.keys(PAPER), d.paper),
    landscape: r.landscape === true,
    margins: { top: margin('top'), right: margin('right'), bottom: margin('bottom'), left: margin('left') },
    header: line(r.header),
    headerAlign: pick(r.headerAlign, PLACES, d.headerAlign),
    footer: line(r.footer),
    footerAlign: pick(r.footerAlign, PLACES, d.footerAlign),
    numbers: pick(r.numbers, ['none', 'header', 'footer'], d.numbers),
    numberAlign: pick(r.numberAlign, PLACES, d.numberAlign),
    numberFormat: pick(r.numberFormat, Object.keys(NUMBER_FORMATS), d.numberFormat),
    skipFirst: r.skipFirst === true,
    style: pick(r.style, ['normal', 'apa'], d.style),
    toc: r.toc === true,
    citeStyle: pick(r.citeStyle, ['apa', 'harvard', 'ieee'], d.citeStyle),
    cover: { on: r.cover?.on === true, ...Object.fromEntries(COVER_FIELDS.map((f) => [f, line(r.cover?.[f], MAX_COVER_TEXT)])) },
  };
}

/** The sheet in centimetres, turned when it is landscape. */
export function pageSize({ paper, landscape }) {
  const { w, h } = PAPER[paper];
  return landscape ? { w: h, h: w } : { w, h };
}

export const presetOf = ({ margins }) =>
  MARGIN_PRESETS.find((p) => Object.entries(p.margins).every(([side, v]) => margins[side] === v))?.id ?? 'custom';

const PAGE = { field: 'page' };
const PAGES = { field: 'pages' };
const NUMBER_PARTS = { n: [PAGE], 'page-n': ['Page ', PAGE], 'n-of-total': [PAGE, ' of ', PAGES], 'page-n-of-total': ['Page ', PAGE, ' of ', PAGES] };

/**
 * What stands where: { header: { left, center, right }, footer: {...} }, each a list of texts
 * and { field: 'page' | 'pages' }. Text and number in the same place share it.
 */
export function headerFooterSlots(setup) {
  const empty = () => ({ left: [], center: [], right: [] });
  const out = { header: empty(), footer: empty() };
  for (const where of ['header', 'footer']) if (setup[where].trim()) out[where][setup[`${where}Align`]].push(setup[where].trim());
  if (setup.numbers !== 'none') {
    const slot = out[setup.numbers][setup.numberAlign];
    if (slot.length) slot.push('  ·  ');
    slot.push(...NUMBER_PARTS[setup.numberFormat]);
  }
  return out;
}

export const hasSlots = (slots) => PLACES.some((p) => slots[p].length > 0);

// A CSS string in which everything but plain letters, digits and spaces is an escape, so text
// typed by a student can't end the string or the <style> element.
const cssString = (s) => `"${[...s].map((c) => (/[A-Za-z0-9 ]/.test(c) ? c : `\\${c.codePointAt(0).toString(16)} `)).join('')}"`;

/** @page rules for printing. Chrome and Edge (131 and later) print the header and footer boxes. */
export function pageCss(raw) {
  const setup = normalizePageSetup(raw);
  const { w, h } = pageSize(setup);
  const m = setup.margins;
  const slots = headerFooterSlots(setup);
  const boxes = [];
  for (const [where, edge] of [['header', 'top'], ['footer', 'bottom']]) {
    for (const place of PLACES) {
      const parts = slots[where][place];
      if (!parts.length) continue;
      const content = parts.map((p) => (typeof p === 'string' ? cssString(p) : `counter(${p.field})`)).join(' ');
      boxes.push([`@${edge}-${place}`, `content: ${content}; font: 9pt Arial, sans-serif; color: #555; vertical-align: middle;`]);
    }
  }
  const rules = boxes.map(([name, css]) => `${name} { ${css} }`).join(' ');
  const first = setup.skipFirst && boxes.length ? `\n@page :first { ${boxes.map(([name]) => `${name} { content: none; }`).join(' ')} }` : '';
  return `@page { size: ${w}cm ${h}cm; margin: ${m.top}cm ${m.right}cm ${m.bottom}cm ${m.left}cm; ${rules} }${first}`;
}

export const CM_PX = 96 / 2.54;

/**
 * Where pages end in one long column: segments start at 0 and at every forced page break.
 * @param {number} total height of the text in px, @param {number[]} breaks where forced pages start
 * @returns {{ lines: number[], pages: number }} lines: automatic page ends, in px from the top
 */
export function pageLines(total, breaks, pageHeight) {
  const starts = [0, ...breaks.filter((b) => b > 0).sort((a, b) => a - b)];
  const lines = [];
  let pages = 0;
  starts.forEach((start, i) => {
    const end = starts[i + 1] ?? total;
    const count = Math.max(1, Math.ceil((end - start - 1) / pageHeight));
    pages += count;
    for (let k = 1; k < count; k += 1) lines.push(start + k * pageHeight);
  });
  return { lines, pages };
}
