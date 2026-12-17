// The Peerlytics document schema (PEER-31), plain ProseMirror.
//
// Node and mark names match the ones the old TipTap editor used (paragraph, heading,
// bulletList, listItem, bold, highlight, ...). Yjs stores those names in each document's
// XML fragment and y-prosemirror maps them straight onto this schema, so live documents
// written before PEER-31 keep opening. The HTML is also the same shape, so text saved in
// documents/{fileId} and in versions parses back unchanged.
import { Schema } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { insideLink } from '../utils/citations.js';
import { BLOCK_DEFAULTS, blockHtmlAttrs, imageHtmlAttrs, readBlockAttrs, readImageAttrs, safeFontFamily, textStyleCss } from './blockStyle.js';

export const FONT_SIZES = ['8pt', '9pt', '10pt', '11pt', '12pt', '14pt', '16pt', '18pt', '20pt', '24pt', '30pt', '36pt'];
export const HEADING_LEVELS = [1, 2, 3];

// Colours come from the toolbar's palette, but HTML can be pasted or stored by anyone, so
// only plain hex and rgb() values survive. Anything else could smuggle CSS.
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$/i;
export function safeColor(value) {
  const v = String(value ?? '').trim();
  return SAFE_COLOR.test(v) ? v : null;
}

export function safeFontSize(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (FONT_SIZES.includes(v)) return v;
  const px = /^(\d+(?:\.\d+)?)px$/.exec(v);
  if (px) {
    // Pasted text often carries px sizes; snap them to the nearest size we offer.
    const pt = Number(px[1]) * 0.75;
    return FONT_SIZES.reduce((best, s) => (Math.abs(parseFloat(s) - pt) < Math.abs(parseFloat(best) - pt) ? s : best));
  }
  return null;
}

/** Links may go to web pages, email addresses, and this document's own citations, notes and equations. */
export function safeHref(value) {
  const v = String(value ?? '').trim();
  if (/^(https?:|mailto:)/i.test(v) || insideLink(v)) return v;
  if (/^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v)) return `https://${v}`;
  return null;
}

// Pictures are kept inside the document as data: URLs (Firestore only, no Storage; see
// docs/editor.md). Remote URLs are refused: they would leak a reader's IP address to
// another site, which is also why utils/sanitizeHtml.js only lets data: pictures through.
const SAFE_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
export function safeImageSrc(value) {
  const v = String(value ?? '').trim();
  return SAFE_IMAGE.test(v) ? v : null;
}

const blockAttrs = Object.fromEntries(Object.entries(BLOCK_DEFAULTS).map(([name, value]) => [name, { default: value }]));

const tables = tableNodes({ tableGroup: 'block', cellContent: 'block+', cellAttributes: {} });

const nodes = {
  doc: { content: 'block+' },

  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: blockAttrs,
    parseDOM: [{ tag: 'p', getAttrs: readBlockAttrs }],
    toDOM: (node) => ['p', Object.fromEntries(blockHtmlAttrs(node.attrs)), 0],
  },

  heading: {
    group: 'block',
    content: 'inline*',
    defining: true,
    attrs: { level: { default: 1 }, ...blockAttrs },
    parseDOM: [1, 2, 3, 4, 5, 6].map((n) => ({
      tag: `h${n}`,
      getAttrs: (dom) => ({ level: Math.min(n, 3), ...readBlockAttrs(dom) }),
    })),
    toDOM: (node) => [`h${node.attrs.level}`, Object.fromEntries(blockHtmlAttrs(node.attrs)), 0],
  },

  blockquote: {
    group: 'block',
    content: 'block+',
    defining: true,
    parseDOM: [{ tag: 'blockquote' }],
    toDOM: () => ['blockquote', 0],
  },

  codeBlock: {
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    attrs: { language: { default: null } },
    parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
    toDOM: () => ['pre', ['code', 0]],
  },

  horizontalRule: {
    group: 'block',
    parseDOM: [{ tag: 'hr' }],
    toDOM: () => ['hr'],
  },

  image: {
    group: 'block',
    draggable: true,
    attrs: { src: {}, alt: { default: '' }, title: { default: '' }, width: { default: null }, align: { default: null }, caption: { default: null } },
    parseDOM: [
      {
        tag: 'img[src]',
        getAttrs: (dom) => {
          const src = safeImageSrc(dom.getAttribute('src'));
          return src ? { src, ...readImageAttrs(dom) } : false;
        },
      },
    ],
    toDOM: (node) => ['img', Object.fromEntries(imageHtmlAttrs(node.attrs))],
  },

  bulletList: {
    group: 'block',
    content: 'listItem+',
    parseDOM: [{ tag: 'ul' }],
    toDOM: () => ['ul', 0],
  },

  orderedList: {
    group: 'block',
    content: 'listItem+',
    attrs: { start: { default: 1 } },
    parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ start: Number(dom.getAttribute('start')) || 1 }) }],
    toDOM: (node) => ['ol', node.attrs.start === 1 ? {} : { start: node.attrs.start }, 0],
  },

  listItem: {
    content: 'paragraph block*',
    defining: true,
    parseDOM: [{ tag: 'li' }],
    toDOM: () => ['li', 0],
  },

  // Checklists use TipTap's HTML (ul/li with data-type) so old and new text agree.
  taskList: {
    group: 'block',
    content: 'taskItem+',
    parseDOM: [{ tag: 'ul[data-type="taskList"]', priority: 60 }],
    toDOM: () => ['ul', { 'data-type': 'taskList' }, 0],
  },

  taskItem: {
    content: 'paragraph block*',
    defining: true,
    attrs: { checked: { default: false } },
    parseDOM: [
      {
        tag: 'li[data-type="taskItem"]',
        priority: 60,
        getAttrs: (dom) => ({ checked: dom.getAttribute('data-checked') === 'true' }),
        // TipTap wrapped the text in a <div> next to the checkbox label.
        contentElement: (dom) => Array.from(dom.children).find((c) => c.tagName === 'DIV') || dom,
      },
    ],
    // No <input> in the HTML: the editor draws the checkbox (nodeViews.js) and read-only
    // views draw it with CSS from data-checked, so the sanitiser needs no form elements.
    toDOM: (node) => ['li', { 'data-type': 'taskItem', 'data-checked': node.attrs.checked ? 'true' : 'false' }, 0],
  },

  table: { ...tables.table, toDOM: () => ['table', ['tbody', 0]] },
  tableRow: tables.table_row,
  tableCell: tables.table_cell,
  tableHeader: tables.table_header,

  text: { group: 'inline' },

  hardBreak: {
    inline: true,
    group: 'inline',
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM: () => ['br'],
  },
};

// prosemirror-tables finds its nodes by tableRole, so the names can follow TipTap's style.
nodes.table.content = 'tableRow+';
nodes.tableRow = { ...nodes.tableRow, content: '(tableCell | tableHeader)*' };

const marks = {
  link: {
    attrs: { href: {} },
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs: (dom) => {
          const href = safeHref(dom.getAttribute('href'));
          return href ? { href } : false;
        },
      },
    ],
    toDOM: (mark) => ['a', { href: mark.attrs.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, 0],
  },

  bold: {
    parseDOM: [
      { tag: 'strong' },
      // Google Docs wraps everything in <b style="font-weight:normal">.
      { tag: 'b', getAttrs: (dom) => dom.style.fontWeight !== 'normal' && null },
      { style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[6-9]\d{2,})$/.test(v) && null },
    ],
    toDOM: () => ['strong', 0],
  },

  italic: {
    parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }],
    toDOM: () => ['em', 0],
  },

  underline: {
    parseDOM: [{ tag: 'u' }, { style: 'text-decoration', getAttrs: (v) => v.includes('underline') && null }],
    toDOM: () => ['u', 0],
  },

  strike: {
    parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }, { style: 'text-decoration', getAttrs: (v) => v.includes('line-through') && null }],
    toDOM: () => ['s', 0],
  },

  code: {
    excludes: '_',
    parseDOM: [{ tag: 'code' }],
    toDOM: () => ['code', 0],
  },

  // Text colour, size and font, one span like TipTap's TextStyle.
  textStyle: {
    attrs: { color: { default: null }, fontSize: { default: null }, fontFamily: { default: null } },
    parseDOM: [
      {
        tag: 'span[style]',
        getAttrs: (dom) => {
          const color = safeColor(dom.style.color);
          const fontSize = safeFontSize(dom.style.fontSize);
          const fontFamily = safeFontFamily(dom.style.fontFamily);
          return color || fontSize || fontFamily ? { color, fontSize, fontFamily } : false;
        },
      },
    ],
    toDOM: (mark) => {
      const style = textStyleCss(mark.attrs);
      return ['span', style ? { style } : {}, 0];
    },
  },

  // The writer's own highlighter pen. Named "marker" because "highlight" is taken below.
  marker: {
    attrs: { color: { default: '#fff59d' } },
    parseDOM: [
      {
        tag: 'mark',
        getAttrs: (dom) => {
          if (dom.hasAttribute('data-type')) return false;
          return { color: safeColor(dom.getAttribute('data-color') || dom.style.backgroundColor) || '#fff59d' };
        },
      },
    ],
    toDOM: (mark) => ['mark', { 'data-color': mark.attrs.color, style: `background-color: ${mark.attrs.color}` }, 0],
  },

  // Analysis flags on a read-only report view (AI-generated or pasted text). Same name and
  // HTML as the old TipTap HighlightMark, so stored reports keep their marks.
  highlight: {
    attrs: { type: { default: 'plagiarism' }, reason: { default: '' }, id: { default: '' } },
    parseDOM: [
      {
        tag: 'mark[data-type]',
        priority: 60,
        getAttrs: (dom) => ({
          type: dom.getAttribute('data-type') === 'ai-generated' ? 'ai-generated' : 'plagiarism',
          reason: dom.getAttribute('data-reason') || '',
          id: dom.getAttribute('data-id') || '',
        }),
      },
    ],
    toDOM: (mark) => {
      const isAI = mark.attrs.type === 'ai-generated';
      return [
        'mark',
        {
          'data-type': mark.attrs.type,
          'data-reason': mark.attrs.reason,
          'data-id': mark.attrs.id,
          class: isAI ? 'pe-flag pe-flag-ai' : 'pe-flag pe-flag-paste',
          title: `${isAI ? 'AI-Generated' : 'Plagiarism'}: ${mark.attrs.reason || 'Flagged'}`,
        },
        0,
      ];
    },
  },
};

export const schema = new Schema({ nodes, marks });
