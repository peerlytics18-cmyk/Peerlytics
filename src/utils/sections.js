// Sections of a document (PEER-32): one place for the rules the backend enforces and the
// editor shows. No imports, so backend/src/sections can load this file too.
//
// A section is groups/{g}/files/{f}/sections/{id}:
//   { title, parentId, order, ownerId, ownerName, editorIds, status, updatedBy, updatedAt }
// Its text is its own live document (collab/src/access.js). Only the backend writes sections.

export const MAX_SECTIONS = 50;
export const MAX_SECTION_DEPTH = 3; // a section, a sub-section and a sub-sub-section
export const MAX_SECTION_TITLE = 100;
export const MAX_SECTION_EDITORS = 10;
export const SECTION_ID = /^[A-Za-z0-9_-]{1,128}$/;
// The first section keeps the id "default": it holds the text the document had before sections.
export const FIRST_SECTION_ID = 'default';

export const SECTION_STATUSES = ['draft', 'writing', 'review', 'done'];
export const STATUS_LABELS = { draft: 'Not started', writing: 'Writing', review: 'Needs review', done: 'Done' };

/**
 * May this person write in the section? Anyone in the group may write in a section nobody owns;
 * once owned, only the owner and the editors they added. (collab/src/access.js has the same rule.)
 */
export function canWriteSection(uid, section) {
  if (!uid || !section) return false;
  if (!section.ownerId) return true;
  return section.ownerId === uid || (Array.isArray(section.editorIds) && section.editorIds.includes(uid));
}

/** May this person rename, move, delete, hand over or set the status of the section? */
export function canManageSection(uid, section) {
  if (!uid || !section) return false;
  return !section.ownerId || section.ownerId === uid;
}

/**
 * Sections in outline order with their depth: [{ ...section, depth }]. A section whose parent
 * is gone is shown at the top level. Ties in `order` keep the id order, so every browser agrees.
 */
export function orderSections(sections) {
  const list = (sections || []).filter((s) => s && s.id);
  const ids = new Set(list.map((s) => s.id));
  const byParent = new Map();
  for (const s of list) {
    const parent = s.parentId && ids.has(s.parentId) && s.parentId !== s.id ? s.parentId : null;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(s);
  }
  const out = [];
  const seen = new Set();
  const walk = (parentId, depth) => {
    const children = (byParent.get(parentId) || []).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1));
    for (const s of children) {
      if (seen.has(s.id)) continue; // a loop in bad data
      seen.add(s.id);
      out.push({ ...s, depth });
      walk(s.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Outline numbers ("1", "2", "2.1") for sections in outline order. */
export function sectionNumbers(ordered) {
  const counters = [];
  return ordered.map((s) => {
    counters.length = s.depth + 1;
    counters[s.depth] = (counters[s.depth] || 0) + 1;
    return counters.map((n) => n || 1).join('.');
  });
}

/** Ids of every section under `id` (not `id` itself). */
export function descendantIds(sections, id) {
  const out = [];
  const walk = (parentId) => {
    for (const s of sections) {
      if (s.parentId === parentId && !out.includes(s.id) && s.id !== id) {
        out.push(s.id);
        walk(s.id);
      }
    }
  };
  walk(id);
  return out;
}

/** How deep `id` is: 0 at the top level. */
export function depthOf(sections, id) {
  let depth = 0;
  let current = sections.find((s) => s.id === id);
  const seen = new Set();
  while (current?.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    depth += 1;
    current = sections.find((s) => s.id === current.parentId);
  }
  return depth;
}

/** Levels below `id`: 0 for a section with no sub-sections. */
export function subtreeHeight(sections, id, seen = new Set()) {
  if (seen.has(id)) return 0;
  seen.add(id);
  const children = sections.filter((s) => s.parentId === id);
  return children.length ? 1 + Math.max(...children.map((c) => subtreeHeight(sections, c.id, seen))) : 0;
}

/**
 * Why `id` can't go under `parentId`, as an error code, or null when it can.
 * NO_PARENT, INSIDE_ITSELF, TOO_DEEP.
 */
export function moveProblem(sections, id, parentId) {
  if (!parentId) return null;
  if (!sections.some((s) => s.id === parentId)) return 'NO_PARENT';
  if (id && (parentId === id || descendantIds(sections, id).includes(parentId))) return 'INSIDE_ITSELF';
  const height = id ? subtreeHeight(sections, id) : 0;
  if (depthOf(sections, parentId) + 1 + height >= MAX_SECTION_DEPTH) return 'TOO_DEEP';
  return null;
}

/**
 * Sections in outline order for the tab bar, with their number and what `uid` may do in each:
 * [{ ...section, depth, number, canWrite, canManage }].
 */
export function describeSections(raw, uid) {
  const ordered = orderSections(raw);
  const numbers = sectionNumbers(ordered);
  return ordered.map((s, i) => ({
    ...s,
    ownerId: s.ownerId ?? null,
    editorIds: s.editorIds || [],
    status: SECTION_STATUSES.includes(s.status) ? s.status : 'draft',
    number: numbers[i],
    canWrite: canWriteSection(uid, s),
    canManage: canManageSection(uid, s),
  }));
}
