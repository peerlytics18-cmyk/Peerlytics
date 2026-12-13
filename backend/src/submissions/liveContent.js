// The text of a file as it is in its live documents (PEER-34), built here on the server so the
// browser can't hand in something other than what the group wrote:
//   - with sections, each section's own document in outline order, joined with its title as
//     the browser does it (src/collab/joinSections.js); a section never opened since sections
//     came is read from its old place in the whole-file document (tab:<id>);
//   - without sections, the whole-file document.
// Each section's title, owner, editors, status and word count are frozen with it.
// Returns null when the file has no live text, for files that never used live editing:
// the caller then uses what is saved in documents/{fileId}.
import * as Y from 'yjs';
import { yFragmentToContent } from '../../../src/collab/yjsHtml.js';
import { joinSections } from '../../../src/collab/joinSections.js';
import { orderSections } from '../../../src/utils/sections.js';
import { liveDocumentName } from '../sections/store.js';

const FIELD = 'default'; // the editor's fragment (src/collab/collab.js COLLAB_FIELD)
const legacyFragment = (sectionId) => (sectionId === FIELD ? FIELD : `tab:${sectionId}`);
const hasContent = ({ html, text }) => text.trim().length > 0 || /<(img|hr|table)\b/.test(html);

function contentOf(state, fragmentName) {
  if (!state?.byteLength) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return yFragmentToContent(doc.getXmlFragment(fragmentName));
  } finally {
    doc.destroy();
  }
}

/**
 * @param {{ db, groupId: string, fileId: string, source: { read(name): Promise<Uint8Array|null> } }} input
 * @returns {Promise<{ html, text, tabs: object[]|null } | null>}
 */
export async function readLiveFile({ db, groupId, fileId, source }) {
  const [sectionsSnap, whole] = await Promise.all([
    db.collection('groups').doc(groupId).collection('files').doc(fileId).collection('sections').get(),
    source.read(liveDocumentName(groupId, fileId)),
  ]);
  if (sectionsSnap.empty) {
    const content = contentOf(whole, FIELD);
    return content && hasContent(content) ? { ...content, tabs: null } : null;
  }

  const sections = orderSections(sectionsSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
  const parts = await Promise.all(
    sections.map(async (s) => {
      const content = contentOf(await source.read(liveDocumentName(groupId, fileId, s.id)), FIELD) ??
        contentOf(whole, legacyFragment(s.id)) ?? { html: '', text: '' };
      return { id: s.id, title: s.title || 'Untitled section', depth: s.depth, ...content };
    })
  );
  if (!parts.some(hasContent)) return null;
  const joined = joinSections(parts);
  return {
    html: joined.html,
    text: joined.text,
    tabs: joined.tabs.map((tab, i) => ({
      ...tab,
      ownerId: sections[i].ownerId || null,
      ownerName: sections[i].ownerName || null,
      editorIds: Array.isArray(sections[i].editorIds) ? sections[i].editorIds : [],
      status: sections[i].status || 'draft',
    })),
  };
}
