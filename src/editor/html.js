// HTML <-> ProseMirror documents. The DOM comes in as a parameter (the browser's `document`
// by default), so the same code runs under node:test with happy-dom.
import { DOMParser as PMDOMParser, DOMSerializer } from 'prosemirror-model';
import { schema as defaultSchema } from './schema.js';

function domOf(dom) {
  const d = dom || (typeof document !== 'undefined' ? document : null);
  if (!d) throw new Error('No DOM available to read or write HTML.');
  return d;
}

/** HTML text -> ProseMirror doc. Empty or unreadable HTML gives one empty paragraph. */
export function htmlToDoc(html, { schema = defaultSchema, dom } = {}) {
  const d = domOf(dom);
  const host = d.createElement('div');
  host.innerHTML = String(html ?? '');
  return PMDOMParser.fromSchema(schema).parse(host);
}

/** A ProseMirror fragment or doc -> HTML text. */
export function fragmentToHtml(fragmentOrDoc, { schema = defaultSchema, dom } = {}) {
  const d = domOf(dom);
  const content = fragmentOrDoc.content && fragmentOrDoc.type ? fragmentOrDoc.content : fragmentOrDoc;
  const out = DOMSerializer.fromSchema(schema).serializeFragment(content, { document: d });
  const host = d.createElement('div');
  host.appendChild(out);
  return host.innerHTML;
}

/** Same as the old editor.getText(): blocks separated by a blank line. */
export function docToText(doc) {
  return doc.textBetween(0, doc.content.size, '\n\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ''));
}

/** True when the document holds no text and no pictures, tables or rules. */
export function isDocEmpty(doc) {
  if (doc.childCount !== 1) return false;
  const only = doc.firstChild;
  return only.type.name === 'paragraph' && only.content.size === 0;
}
