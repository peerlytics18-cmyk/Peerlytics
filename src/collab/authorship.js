// Who wrote which text of a live document (PEER-40), worked out on the server at hand-in.
//
// Every character in a Yjs document belongs to the item that inserted it, and the item keeps
// the client id of the editor session that made it. The collab server records which signed-in
// account sent changes with each client id (collab/src/authors.js), so here each run of text
// gets its real author. A section's owner is never assumed to be the author of its text.
//
// The result goes into the report and the submissions as `authorship`, block by block in the
// order the HTML has its text blocks (p, h1-h6, pre), so the lecturer's view can colour the
// submitted HTML without changing it. Firestore can't store arrays of arrays, so the runs of a
// block are one flat list: [author, length, author, length, ...].
//
// Authors: 0, 1, 2 ... index into `authors`; and four that are nobody:
export const NOT_RECORDED = -1; // written before PEER-40, or by the server copying old text
export const COPIED_IN = -2; //   the one-time copy of text from before live editing
export const DISPUTED = -3; //    a client id two accounts used: credited to nobody
export const RESTORED = -4; //     put back from an earlier version (PEER-50)
export const AUTHORSHIP_VERSION = 1;

// No imports, like yjsHtml.js: it only reads the Yjs types' fields, so the backend and the
// collab server can use it with whichever copy of yjs they load.
const TEXTBLOCKS = new Set(['paragraph', 'heading', 'codeBlock']);
// The nodes yjsHtml.js draws; anything else is not in the HTML, so it isn't counted here.
const DRAWN = new Set([
  'paragraph', 'heading', 'blockquote', 'codeBlock', 'horizontalRule', 'image', 'bulletList', 'orderedList',
  'listItem', 'taskList', 'taskItem', 'table', 'tableRow', 'tableCell', 'tableHeader', 'hardBreak',
]);
const isText = (type) => typeof type?.toDelta === 'function';

/** The author of one item's text, cut where it changes: [[key, length]]. */
function cut(entry, clock, length) {
  if (!entry?.uid) return [[NOT_RECORDED, length]];
  if (entry.disputed) return [[DISPUTED, length]];
  const restored = entry.restored || []; // [from, to, from, to, ...] clocks
  const keyAt = (at) => {
    if (entry.seededBelow && at < entry.seededBelow) return COPIED_IN;
    for (let i = 0; i + 1 < restored.length; i += 2) if (at >= restored[i] && at < restored[i + 1]) return RESTORED;
    return entry.uid;
  };
  const end = clock + length;
  const edges = [entry.seededBelow || 0, ...restored].filter((c) => c > clock && c < end).sort((a, b) => a - b);
  const out = [];
  let from = clock;
  for (const to of [...edges, end]) {
    if (to > from) out.push([keyAt(from), to - from]);
    from = to;
  }
  return out;
}

/** Runs [[key, length, client]] of one Y.XmlText, in order, deleted text left out. */
function textRuns(text, clients, out) {
  for (let item = text._start; item; item = item.right) {
    if (item.deleted || typeof item.content?.str !== 'string') continue;
    const { client, clock } = item.id;
    for (const [key, length] of cut(clients[String(client)], clock, item.content.str.length)) out.push([key, length, client]);
  }
}

/** Every text block of a fragment, depth first (the order of the HTML): [{ n, runs, clientIds }]. */
export function fragmentBlocks(fragment, clients = {}) {
  const blocks = [];
  const walk = (type) => {
    for (const child of type.toArray()) {
      if (isText(child) || typeof child?.nodeName !== 'string' || !DRAWN.has(child.nodeName)) continue;
      if (TEXTBLOCKS.has(child.nodeName)) {
        const runs = [];
        for (const inner of child.toArray()) if (isText(inner)) textRuns(inner, clients, runs);
        blocks.push({ n: runs.reduce((sum, r) => sum + r[1], 0), runs, clientIds: [...new Set(runs.map((r) => String(r[2])))] });
      } else if (typeof child.toArray === 'function') {
        walk(child);
      }
    }
  };
  walk(fragment);
  return blocks;
}

/**
 * The stored form, for a document made of `parts` in order (one per section, or one).
 * parts: [{ title, blocks: fragmentBlocks(...), clients }]; joinSections() puts each section's
 * title before it as a heading when there is more than one, so a title block is added too.
 * names: { uid: name }.
 */
export function buildAuthorship(parts, names = {}) {
  const authors = [];
  const indexOf = new Map();
  const author = (key) => {
    if (typeof key === 'number') return key;
    if (!indexOf.has(key)) {
      indexOf.set(key, authors.length);
      authors.push({ uid: key, name: names[key] || null, chars: 0, inserted: 0, sessions: 0, bulk: 0 });
    }
    return indexOf.get(key);
  };

  const blocks = [];
  const titled = parts.length > 1;
  parts.forEach((part, section) => {
    if (titled) blocks.push({ n: String(part.title || '').length, title: true, section, runs: [] });
    for (const block of part.blocks) {
      const runs = [];
      for (const [key, length] of block.runs) {
        const a = author(key);
        if (a >= 0) authors[a].chars += length;
        if (runs.length && runs[runs.length - 2] === a) runs[runs.length - 1] += length;
        else runs.push(a, length);
      }
      // When the text was written: the editor sessions whose text is in this block.
      const sessions = block.clientIds.map((id) => part.clients[id]).filter((s) => s?.uid && !s.disputed);
      const out = { n: block.n, section, runs };
      if (sessions.length) {
        const first = sessions.reduce((a, b) => (b.from < a.from ? b : a));
        out.from = first.from;
        out.to = Math.max(...sessions.map((s) => s.to || s.from));
        out.origin = author(first.uid);
      }
      blocks.push(out);
    }
  });

  // Each author's sessions across every live document of the file, including text later deleted.
  const seen = new Set();
  for (const part of parts) {
    for (const [id, s] of Object.entries(part.clients || {})) {
      if (!s?.uid || s.disputed || seen.has(`${part.doc}:${id}`)) continue;
      seen.add(`${part.doc}:${id}`);
      const a = author(s.uid);
      authors[a].inserted += s.chars || 0;
      authors[a].sessions += 1;
      authors[a].bulk += s.bulk || 0;
    }
  }
  return { version: AUTHORSHIP_VERSION, authors, blocks };
}

/** Keep the stored form under `maxBytes` (a Firestore document is at most 1 MiB). */
export function fitAuthorship(authorship, maxBytes = 200_000) {
  if (JSON.stringify(authorship).length <= maxBytes) return authorship;
  const blocks = [];
  let size = JSON.stringify({ ...authorship, blocks: [], truncated: true }).length;
  for (const block of authorship.blocks) {
    size += JSON.stringify(block).length + 1;
    if (size > maxBytes) break;
    blocks.push(block);
  }
  return { ...authorship, blocks, truncated: true };
}
