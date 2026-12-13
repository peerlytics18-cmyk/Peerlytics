// The tab list a document had before sections (PEER-32). Document tabs used to live inside the
// file's one live document (collabDocs/group:<g>:file:<f>): a Y.Array "tabs" of Y.Maps
// { id, title, parentId, order }, and one fragment of text per tab. When the file is split into
// sections, each old tab becomes a section with the same id, and the collab server copies its
// text over (collab/src/server.js). Nothing here changes the old document.
import * as Y from 'yjs';
import { FIRST_SECTION_ID, MAX_SECTION_TITLE, MAX_SECTIONS, SECTION_ID } from '../../../src/utils/sections.js';

/**
 * The old tabs as [{ id, title, parentId, order }], or [] when the state has none.
 * Bad entries are skipped; the first copy of a duplicated id wins, as it did in the editor.
 */
export function legacyTabs(state) {
  if (!state || !state.byteLength) return [];
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    const seen = new Set();
    const out = [];
    doc.getArray('tabs').forEach((entry) => {
      if (!(entry instanceof Y.Map)) return;
      const id = entry.get('id');
      if (typeof id !== 'string' || !SECTION_ID.test(id) || seen.has(id) || out.length >= MAX_SECTIONS) return;
      seen.add(id);
      const title = String(entry.get('title') ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_SECTION_TITLE) || 'Untitled section';
      const parentId = typeof entry.get('parentId') === 'string' ? entry.get('parentId') : null;
      const order = Number.isFinite(entry.get('order')) ? entry.get('order') : out.length;
      out.push({ id, title, parentId, order });
    });
    // A parent that is gone (deleted while someone moved a child) puts the child at the top.
    return out.map((t) => (t.parentId && !seen.has(t.parentId) ? { ...t, parentId: null } : t));
  } finally {
    doc.destroy();
  }
}

/** The sections a file starts with: its old tabs, or one section holding all its text. */
export function startingSections(state) {
  const tabs = legacyTabs(state);
  return tabs.length ? tabs : [{ id: FIRST_SECTION_ID, title: 'Section 1', parentId: null, order: 0 }];
}
