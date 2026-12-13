// The whole document from its sections (PEER-32), for saving, analysis and the report: each
// section's live document is turned into { html, text } with the editor's schema, and the parts
// are joined with their titles. The HTML keeps the format document tabs used
// (<hN data-tab-id>), so reports and feedback anchors made before sections still match.
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { schema as editorSchema } from '../editor/schema.js';
import { docToText, fragmentToHtml } from '../editor/html.js';
import { COLLAB_FIELD } from './collab.js';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const countWords = (text) => String(text || '').split(/\s+/).filter(Boolean).length;

/** { html, text } of one Yjs fragment. */
export function serializeFragment(fragment, schema = editorSchema) {
  const node = yXmlFragmentToProseMirrorRootNode(fragment, schema);
  return { html: fragmentToHtml(node, { schema }), text: docToText(node) };
}

/**
 * Join the parts of a document: parts = [{ id, title, depth, html, text }] in outline order.
 * Returns { html, text, tabs: [{ id, title, depth, wordCount }] }. A document with a single
 * section is saved exactly as it was before sections, without a title.
 */
export function joinSections(parts) {
  const tabs = parts.map(({ id, title, depth, text }) => ({ id, title, depth: Math.min(depth, 2), wordCount: countWords(text) }));
  if (parts.length === 1) return { html: parts[0].html, text: parts[0].text, tabs };
  return {
    html: parts
      .map(({ id, title, depth, html }) => {
        const level = Math.min(depth, 2) + 1;
        return `<h${level} data-tab-id="${escapeHtml(id)}">${escapeHtml(title)}</h${level}>${html}`;
      })
      .join(''),
    text: parts.map(({ title, text }) => `${title}\n${text}`.trim()).join('\n\n'),
    tabs,
  };
}

/** The whole document from sections in outline order and their Y.Docs: (id) => Y.Doc. */
export function exportSections(sections, docOf, schema = editorSchema) {
  return joinSections(
    sections.map((s) => ({ id: s.id, title: s.title, depth: s.depth, ...serializeFragment(docOf(s.id).getXmlFragment(COLLAB_FIELD), schema) }))
  );
}
