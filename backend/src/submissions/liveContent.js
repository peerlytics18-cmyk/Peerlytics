// The text of a file as it is in its live documents (PEER-34), built here on the server so the
// browser can't hand in something other than what the group wrote:
//   - with sections, each section's own document in outline order, joined with its title as
//     the browser does it (src/collab/joinSections.js); a section never opened since sections
//     came is read from its old place in the whole-file document (tab:<id>);
//   - without sections, the whole-file document.
// Each section's title, owner, editors, status and word count are frozen with it, and who
// wrote which text (src/collab/authorship.js, PEER-40) from the collab server's records.
// Returns null when the file has no live text, for files that never used live editing:
// the caller then uses what is saved in documents/{fileId}.
import * as Y from 'yjs';
import { yFragmentToContent } from '../../../src/collab/yjsHtml.js';
import { buildAuthorship, fitAuthorship, fragmentBlocks } from '../../../src/collab/authorship.js';
import { joinSections } from '../../../src/collab/joinSections.js';
import { orderSections } from '../../../src/utils/sections.js';
import { liveDocumentName } from '../sections/store.js';

const FIELD = 'default'; // the editor's fragment (src/collab/collab.js COLLAB_FIELD)
const legacyFragment = (sectionId) => (sectionId === FIELD ? FIELD : `tab:${sectionId}`);
const hasContent = ({ html, text }) => text.trim().length > 0 || /<(img|hr|table)\b/.test(html);

/** { html, text, blocks } of one fragment, or null; blocks say who wrote each text block. */
function contentOf(state, fragmentName, clients = {}) {
  if (!state?.byteLength) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    const fragment = doc.getXmlFragment(fragmentName);
    return { ...yFragmentToContent(fragment), blocks: fragmentBlocks(fragment, clients) };
  } finally {
    doc.destroy();
  }
}

const readAuthors = (source, name) => (source.authors ? source.authors(name).catch(() => ({})) : Promise.resolve({}));

/** users/{uid}.name of every author, so the stored form names them as they were. */
async function namesOf(db, parts) {
  const uids = new Set();
  for (const part of parts) for (const s of Object.values(part.clients)) if (s?.uid) uids.add(s.uid);
  if (!uids.size) return {};
  const snaps = await db.getAll(...[...uids].map((uid) => db.collection('users').doc(uid)));
  return Object.fromEntries(snaps.map((s) => [s.id, (s.exists && (s.get('name') || s.get('displayName'))) || null]));
}

async function authorshipOf(db, parts) {
  const authorship = buildAuthorship(parts, await namesOf(db, parts));
  return fitAuthorship(authorship);
}

/**
 * @param {{ db, groupId: string, fileId: string, source: { read(name): Promise<Uint8Array|null> } }} input
 * @returns {Promise<{ html, text, tabs: object[]|null, authorship } | null>}
 */
export async function readLiveFile({ db, groupId, fileId, source }) {
  const wholeName = liveDocumentName(groupId, fileId);
  const [sectionsSnap, whole, wholeClients] = await Promise.all([
    db.collection('groups').doc(groupId).collection('files').doc(fileId).collection('sections').get(),
    source.read(wholeName),
    readAuthors(source, wholeName),
  ]);
  if (sectionsSnap.empty) {
    const content = contentOf(whole, FIELD, wholeClients);
    if (!content || !hasContent(content)) return null;
    const { blocks, ...rest } = content;
    const authorship = await authorshipOf(db, [{ title: '', blocks, clients: wholeClients, doc: wholeName }]);
    return { ...rest, tabs: null, authorship };
  }

  const sections = orderSections(sectionsSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
  const parts = await Promise.all(
    sections.map(async (s) => {
      const name = liveDocumentName(groupId, fileId, s.id);
      const [state, clients] = await Promise.all([source.read(name), readAuthors(source, name)]);
      const own = contentOf(state, FIELD, clients);
      // A section never opened since sections came: its old tab in the whole-file document.
      const content = own ?? contentOf(whole, legacyFragment(s.id), wholeClients) ?? { html: '', text: '', blocks: [] };
      const from = own ? { clients, doc: name } : { clients: wholeClients, doc: wholeName };
      return { id: s.id, title: s.title || 'Untitled section', depth: s.depth, ...content, ...from };
    })
  );
  if (!parts.some(hasContent)) return null;
  const joined = joinSections(parts);
  return {
    html: joined.html,
    text: joined.text,
    authorship: await authorshipOf(db, parts),
    tabs: joined.tabs.map((tab, i) => ({
      ...tab,
      ownerId: sections[i].ownerId || null,
      ownerName: sections[i].ownerName || null,
      editorIds: Array.isArray(sections[i].editorIds) ? sections[i].editorIds : [],
      status: sections[i].status || 'draft',
    })),
  };
}
