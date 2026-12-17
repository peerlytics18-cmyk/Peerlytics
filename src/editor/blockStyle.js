// How a paragraph and a run of text are styled (PEER-47), as the CSS saved in the HTML. Used by
// the editor's schema and by the server's converter (src/collab/yjsHtml.js), so both write the
// same text. Live documents can hold anything a browser sent, so only listed values get out.
export const ALIGNMENTS = ['left', 'center', 'right', 'justify'];
export const LINE_HEIGHTS = ['1', '1.15', '1.5', '2'];
/** Space before and after a paragraph, in points. */
export const SPACES = [0, 6, 12, 18, 24];
export const INDENT_PT = 36; // half an inch a step, as in Word and Google Docs
export const MAX_INDENT = 8;

/** Fonts found on most computers; the generic name after each is used where it is missing. */
export const FONT_FAMILIES = [
  { name: 'Arial', generic: 'sans-serif' },
  { name: 'Calibri', generic: 'sans-serif' },
  { name: 'Cambria', generic: 'serif' },
  { name: 'Courier New', generic: 'monospace' },
  { name: 'Garamond', generic: 'serif' },
  { name: 'Georgia', generic: 'serif' },
  { name: 'Tahoma', generic: 'sans-serif' },
  { name: 'Times New Roman', generic: 'serif' },
  { name: 'Trebuchet MS', generic: 'sans-serif' },
  { name: 'Verdana', generic: 'sans-serif' },
];

/** The listed font a CSS font-family starts with, or null. */
export function safeFontFamily(value) {
  const first = String(value ?? '').split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
  return FONT_FAMILIES.find((f) => f.name.toLowerCase() === first)?.name ?? null;
}

const fontCss = (name) => {
  const font = FONT_FAMILIES.find((f) => f.name === name);
  if (!font) return null;
  return `font-family: ${font.name.includes(' ') ? `"${font.name}"` : font.name}, ${font.generic}`;
};

export function textStyleCss({ color, fontSize, fontFamily } = {}) {
  return [color && `color: ${color}`, fontSize && `font-size: ${fontSize}`, fontCss(fontFamily)].filter(Boolean).join('; ');
}

export const BLOCK_DEFAULTS = Object.freeze({ textAlign: null, lineHeight: null, spaceBefore: null, spaceAfter: null, indent: null, pageBreak: null });

/** The HTML attributes of a paragraph or heading: [[name, value]]. */
export function blockHtmlAttrs(attrs = {}) {
  const indent = Number.isInteger(attrs.indent) && attrs.indent > 0 && attrs.indent <= MAX_INDENT ? attrs.indent : 0;
  const style = [
    ALIGNMENTS.includes(attrs.textAlign) && `text-align: ${attrs.textAlign}`,
    LINE_HEIGHTS.includes(attrs.lineHeight) && `line-height: ${attrs.lineHeight}`,
    SPACES.includes(attrs.spaceBefore) && `margin-top: ${attrs.spaceBefore}pt`,
    SPACES.includes(attrs.spaceAfter) && `margin-bottom: ${attrs.spaceAfter}pt`,
    indent && `margin-left: ${indent * INDENT_PT}pt`,
  ].filter(Boolean).join('; ');
  return [...(style ? [['style', style]] : []), ...(attrs.pageBreak === true ? [['data-page-break', 'true']] : [])];
}

export const IMAGE_WIDTHS = [25, 50, 75, 100]; // per cent of the text's width
export const MAX_CAPTION = 200;
const IMAGE_PLACES = ['left', 'right']; // centre is the default

/** The HTML attributes of a picture. The caption is an attribute; "Figure 1" is added by finish.js. */
export function imageHtmlAttrs({ src, alt, title, width, align, caption } = {}) {
  return [
    ['src', src],
    ['alt', alt || ''],
    ['title', title || null],
    ['data-width', IMAGE_WIDTHS.includes(width) ? String(width) : null],
    ['data-align', IMAGE_PLACES.includes(align) ? align : null],
    ['data-caption', caption ? String(caption).slice(0, MAX_CAPTION) : null],
  ].filter(([, v]) => v !== null && v !== undefined);
}

export function readImageAttrs(dom) {
  const width = Number(dom.getAttribute('data-width'));
  const align = dom.getAttribute('data-align');
  return {
    alt: dom.getAttribute('alt') || '',
    title: dom.getAttribute('title') || '',
    width: IMAGE_WIDTHS.includes(width) ? width : null,
    align: IMAGE_PLACES.includes(align) ? align : null,
    caption: (dom.getAttribute('data-caption') || '').slice(0, MAX_CAPTION) || null,
  };
}

const points = (value) => {
  const m = /^(\d+(?:\.\d+)?)(pt|px)?$/.exec(String(value ?? '').trim());
  return m ? Number(m[1]) * (m[2] === 'px' ? 0.75 : 1) : null;
};

/** The same attributes read back from an element; anything not offered is left out. */
export function readBlockAttrs(dom) {
  const style = dom.style || {};
  const align = String(style.textAlign || dom.getAttribute?.('align') || '').toLowerCase();
  const space = (v) => (SPACES.includes(points(v)) ? points(v) : null);
  const indent = (points(style.marginLeft) ?? 0) / INDENT_PT;
  return {
    textAlign: ALIGNMENTS.includes(align) && align !== 'left' ? align : null,
    lineHeight: LINE_HEIGHTS.includes(String(style.lineHeight)) ? String(style.lineHeight) : null,
    spaceBefore: space(style.marginTop),
    spaceAfter: space(style.marginBottom),
    indent: Number.isInteger(indent) && indent > 0 && indent <= MAX_INDENT ? indent : null,
    pageBreak: dom.getAttribute?.('data-page-break') === 'true' ? true : null,
  };
}
