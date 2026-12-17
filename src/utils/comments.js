// Comments students leave for each other in a document (PEER-50). Shared by the backend, which
// writes them (backend/src/comments), and the editor's panel. Pure functions.
//
//   groups/{g}/files/{f}/comments/{id}
//     a thread  { parentId: null, sectionId, quote: { exact, prefix, suffix }, text, mentions,
//                 by, byName, at, resolved, resolvedBy, resolvedByName, resolvedAt }
//     a reply   { parentId, text, mentions, by, byName, at }

export const MAX_COMMENT = 2000;
export const MAX_COMMENTS = 500; // in one document, replies included
export const MAX_MENTIONS = 20;

const isWordChar = (c) => Boolean(c) && /[\p{L}\p{N}_]/u.test(c);

/** The members written as "@Name" in a comment: [uid]. members: [{ id, name }]. */
export function mentionsIn(text, members = []) {
  const taken = []; // [start, end) of names already matched, so "@Sonam Dorji" isn't also "@Sonam"
  const found = [];
  const low = String(text || '').toLowerCase();
  for (const m of [...members].sort((a, b) => (b.name || '').length - (a.name || '').length)) {
    const tag = m.name ? `@${m.name.toLowerCase()}` : null;
    if (!tag) continue;
    for (let i = low.indexOf(tag); i !== -1; i = low.indexOf(tag, i + 1)) {
      const end = i + tag.length;
      // Two members with one name are both told.
      const inLonger = taken.some((t) => i >= t.start && i < t.end && t.tag !== tag);
      if (inLonger || isWordChar(low[end])) continue;
      taken.push({ start: i, end, tag });
      found.push(m.id);
      break;
    }
  }
  return [...new Set(found)].slice(0, MAX_MENTIONS);
}

const ms = (at) => (typeof at?.toMillis === 'function' ? at.toMillis() : at ? new Date(at).getTime() : Infinity); // just sent: no time yet

/** Flat comments -> threads, newest first, each with its replies in order. */
export function threadsOf(comments = []) {
  const replies = new Map();
  for (const c of comments) if (c.parentId) replies.set(c.parentId, [...(replies.get(c.parentId) || []), c]);
  return comments
    .filter((c) => !c.parentId)
    .sort((a, b) => ms(b.at) - ms(a.at) || 0)
    .map((c) => ({ ...c, replies: (replies.get(c.id) || []).sort((a, b) => ms(a.at) - ms(b.at) || 0) }));
}
