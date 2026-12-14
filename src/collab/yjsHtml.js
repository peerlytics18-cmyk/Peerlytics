// A live document's text as { html, text }, read straight from its Yjs XML (PEER-34).
//
// The server builds the submitted text from the live documents, so a browser can't hand in
// something other than what the group wrote. The server has no ProseMirror view and no DOM,
// so this walks the Y.XmlFragment itself and writes the same HTML the editor's schema writes
// (src/editor/schema.js toDOM through prosemirror-model's DOMSerializer) and the same text as
// docToText (src/editor/html.js). yjsHtml.test.js feeds every node and mark through both and
// requires identical output, so a change to the schema has to be made here too.
//
// No imports: it only calls toDelta / nodeName / getAttributes / toArray on the Yjs types, so
// the backend and the collab server can use it with whichever copy of yjs they load.

// Marks in schema order: ProseMirror sorts a text's marks by this rank and nests them in it.
const MARKS = ['link', 'bold', 'italic', 'underline', 'strike', 'code', 'textStyle', 'marker', 'highlight'];
const MARK_DEFAULTS = {
  textStyle: { color: null, fontSize: null },
  marker: { color: '#fff59d' },
  highlight: { type: 'plagiarism', reason: '', id: '' },
};
const NODE_DEFAULTS = {
  paragraph: { textAlign: null },
  heading: { level: 1, textAlign: null },
  codeBlock: { language: null },
  image: { alt: '', title: '' },
  orderedList: { start: 1 },
  taskItem: { checked: false },
  tableCell: { colspan: 1, rowspan: 1, colwidth: null },
  tableHeader: { colspan: 1, rowspan: 1, colwidth: null },
};
// Blocks whose content is inline: docToText puts a blank line before each one but the first.
const TEXTBLOCKS = new Set(['paragraph', 'heading', 'codeBlock']);
const VOID = new Set(['hr', 'img', 'br']);
// y-prosemirror stores a mark that may overlap itself as "name--<hash>".
const HASHED_MARK = /(.*)(--[a-zA-Z0-9+/=]{8})$/;

// The HTML serialisation algorithm's escaping (what innerHTML gives back).
const escapeText = (s) => String(s).replace(/[&<>\u00a0]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\u00a0': '&nbsp;' })[c]);
const escapeAttr = (s) => String(s).replace(/[&"\u00a0]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '\u00a0': '&nbsp;' })[c]);

// ProseMirror sets style through style.cssText, and the DOM gives it back as "a: b; c: d;".
const cssText = (style) =>
  String(style)
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => `${d};`)
    .join(' ');

/** <tag a="b"> from [name, value] pairs; null and undefined values are left out, like setAttribute isn't called. */
function openTag(tag, attrs = []) {
  const list = attrs
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => ` ${k}="${escapeAttr(k === 'style' ? cssText(v) : v)}"`);
  return `<${tag}${list.join('')}>`;
}
const closeTag = (tag) => (VOID.has(tag) ? '' : `</${tag}>`);

const isText = (type) => typeof type?.toDelta === 'function';
const withDefaults = (defaults, stored) => {
  const out = { ...defaults };
  for (const key of Object.keys(stored || {})) if (stored[key] !== undefined) out[key] = stored[key];
  return out;
};

// ---------------------------------------------------------------- marks

function marksOf(attributes) {
  const marks = [];
  for (const [key, value] of Object.entries(attributes || {})) {
    const name = HASHED_MARK.exec(key)?.[1] ?? key;
    if (!MARKS.includes(name)) continue; // a mark this schema doesn't know isn't drawn
    const defaults = MARK_DEFAULTS[name] || {};
    const attrs = {};
    // Only the schema's own attributes count, as in schema.mark(name, attrs).
    for (const k of name === 'link' ? ['href'] : Object.keys(defaults)) attrs[k] = value?.[k] !== undefined ? value[k] : defaults[k];
    marks.push({ name, attrs });
  }
  return marks.sort((a, b) => MARKS.indexOf(a.name) - MARKS.indexOf(b.name));
}

const sameMark = (a, b) => a.name === b.name && JSON.stringify(a.attrs) === JSON.stringify(b.attrs);

function markTag({ name, attrs }) {
  switch (name) {
    case 'link':
      return ['a', [['href', attrs.href], ['target', '_blank'], ['rel', 'noopener noreferrer nofollow']]];
    case 'bold':
      return ['strong'];
    case 'italic':
      return ['em'];
    case 'underline':
      return ['u'];
    case 'strike':
      return ['s'];
    case 'code':
      return ['code'];
    case 'textStyle': {
      const style = [attrs.color && `color: ${attrs.color}`, attrs.fontSize && `font-size: ${attrs.fontSize}`].filter(Boolean).join('; ');
      return ['span', style ? [['style', style]] : []];
    }
    case 'marker':
      return ['mark', [['data-color', attrs.color], ['style', `background-color: ${attrs.color}`]]];
    case 'highlight': {
      const isAI = attrs.type === 'ai-generated';
      return [
        'mark',
        [
          ['data-type', attrs.type],
          ['data-reason', attrs.reason],
          ['data-id', attrs.id],
          ['class', isAI ? 'pe-flag pe-flag-ai' : 'pe-flag pe-flag-paste'],
          ['title', `${isAI ? 'AI-Generated' : 'Plagiarism'}: ${attrs.reason || 'Flagged'}`],
        ],
      ];
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------- nodes

/** A node's children as ProseMirror would see them: text runs (with marks) and elements. */
function childrenOf(type) {
  const out = [];
  for (const child of type.toArray()) {
    if (isText(child)) {
      for (const d of child.toDelta()) {
        if (typeof d.insert === 'string' && d.insert.length) out.push({ text: d.insert, marks: marksOf(d.attributes) });
      }
    } else if (typeof child?.nodeName === 'string') {
      out.push({ element: child, marks: [] });
    }
  }
  return out;
}

function nodeTag(name, attrs) {
  const align = attrs.textAlign ? [['style', `text-align: ${attrs.textAlign}`]] : [];
  const cell = () => [
    ['colspan', attrs.colspan != 1 ? attrs.colspan : null], // != as prosemirror-tables
    ['rowspan', attrs.rowspan != 1 ? attrs.rowspan : null], 
    ['data-colwidth', attrs.colwidth ? [].concat(attrs.colwidth).join(',') : null],
  ];
  switch (name) {
    case 'paragraph':
      return [['p', align]];
    case 'heading':
      return [[`h${attrs.level}`, align]];
    case 'blockquote':
      return [['blockquote']];
    case 'codeBlock':
      return [['pre'], ['code']];
    case 'horizontalRule':
      return [['hr']];
    case 'image':
      return [['img', [['src', attrs.src], ['alt', attrs.alt || ''], ['title', attrs.title || null]]]];
    case 'bulletList':
      return [['ul']];
    case 'orderedList':
      return [['ol', attrs.start === 1 ? [] : [['start', attrs.start]]]];
    case 'listItem':
      return [['li']];
    case 'taskList':
      return [['ul', [['data-type', 'taskList']]]];
    case 'taskItem':
      return [['li', [['data-type', 'taskItem'], ['data-checked', attrs.checked ? 'true' : 'false']]]];
    case 'table':
      return [['table'], ['tbody']];
    case 'tableRow':
      return [['tr']];
    case 'tableCell':
      return [['td', cell()]];
    case 'tableHeader':
      return [['th', cell()]];
    case 'hardBreak':
      return [['br']];
    default:
      return null;
  }
}

/** Serialise a list of children the way DOMSerializer.serializeFragment does, marks kept open across runs. */
function renderChildren(children, out) {
  const active = []; // open marks, outermost first: [{ mark, tag }]
  for (const child of children) {
    let keep = 0;
    while (keep < active.length && keep < child.marks.length && sameMark(child.marks[keep], active[keep].mark)) keep++;
    while (active.length > keep) out.push(closeTag(active.pop().tag));
    for (const mark of child.marks.slice(keep)) {
      const tag = markTag(mark);
      if (!tag) continue;
      out.push(openTag(tag[0], tag[1]));
      active.push({ mark, tag: tag[0] });
    }
    if (child.element) renderElement(child.element, out);
    else out.push(escapeText(child.text));
  }
  while (active.length) out.push(closeTag(active.pop().tag));
}

function renderElement(el, out) {
  const name = el.nodeName;
  const tags = nodeTag(name, withDefaults(NODE_DEFAULTS[name] || {}, el.getAttributes()));
  if (!tags) return; // a node this schema doesn't know isn't drawn (y-prosemirror drops it too)
  for (const [tag, attrs] of tags) out.push(openTag(tag, attrs));
  if (typeof el.toArray === 'function') renderChildren(childrenOf(el), out);
  for (let i = tags.length - 1; i >= 0; i--) out.push(closeTag(tags[i][0]));
}

// ---------------------------------------------------------------- text

/** Same as docToText: textBetween(..., '\n\n', hardBreak => '\n'). */
function collectText(type, state) {
  for (const child of childrenOf(type)) {
    if (!child.element) {
      state.text += child.text;
      continue;
    }
    const name = child.element.nodeName;
    if (!nodeTag(name, {})) continue;
    if (TEXTBLOCKS.has(name)) {
      if (state.first) state.first = false;
      else state.text += '\n\n';
    }
    if (name === 'hardBreak') state.text += '\n';
    else if (typeof child.element.toArray === 'function') collectText(child.element, state);
  }
}

/** { html, text } of a Y.XmlFragment written by y-prosemirror on the editor's schema. */
export function yFragmentToContent(fragment) {
  const out = [];
  renderChildren(childrenOf(fragment), out);
  const state = { text: '', first: true };
  collectText(fragment, state);
  return { html: out.join(''), text: state.text };
}
