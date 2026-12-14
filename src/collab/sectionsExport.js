// The whole document from its sections (PEER-32), for saving, analysis and the report: each
// section's live document is turned into { html, text } with the editor's schema, and the parts
// are joined with their titles. The HTML keeps the format document tabs used
// (<hN data-tab-id>), so reports and feedback anchors made before sections still match.
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { schema as editorSchema } from '../editor/schema.js';
import { docToText, fragmentToHtml } from '../editor/html.js';
import { COLLAB_FIELD } from './collab.js';
import { joinSections } from './joinSections.js';

export { joinSections };

/** { html, text } of one Yjs fragment. */
export function serializeFragment(fragment, schema = editorSchema) {
  const node = yXmlFragmentToProseMirrorRootNode(fragment, schema);
  return { html: fragmentToHtml(node, { schema }), text: docToText(node) };
}

/** The whole document from sections in outline order and their Y.Docs: (id) => Y.Doc. */
export function exportSections(sections, docOf, schema = editorSchema) {
  return joinSections(
    sections.map((s) => ({ id: s.id, title: s.title, depth: s.depth, ...serializeFragment(docOf(s.id).getXmlFragment(COLLAB_FIELD), schema) }))
  );
}
