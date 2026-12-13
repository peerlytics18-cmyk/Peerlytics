// Turn a tab's Yjs fragment into { html, text } with the editor's schema, so tabs other
// than the one on screen can be saved and analysed too.
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { schema as editorSchema } from '../editor/schema.js';
import { docToText, fragmentToHtml } from '../editor/html.js';
import { exportTabs } from './tabs.js';

export function fragmentSerializer(schema = editorSchema) {
  return (fragment) => {
    const node = yXmlFragmentToProseMirrorRootNode(fragment, schema);
    return { html: fragmentToHtml(node, { schema }), text: docToText(node) };
  };
}

/** The whole document, every tab with its title: { html, text, tabs }. */
export function exportDocument(ydoc, schema = editorSchema) {
  return exportTabs(ydoc, fragmentSerializer(schema));
}
