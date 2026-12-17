// The lecturer's "Who wrote what" view (PEER-40): plain logic, no React, so it is tested alone.
// `authorship` is what the server froze at hand-in (src/collab/authorship.js): authors, and
// per text block of the submitted HTML its runs [author, length, ...], when and who started it.
import { COPIED_IN, DISPUTED, NOT_RECORDED, RESTORED } from '../collab/authorship.js';

export { COPIED_IN, DISPUTED, NOT_RECORDED, RESTORED };
// The HTML's text blocks, in the order the server counted them.
export const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, pre';

// The validated categorical palette (dataviz palette.md), in fixed order: author 0 is always
// slot 1. Light and dark steps of the same hues.
const LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const MAX_COLOURED = LIGHT.length;
const NOBODY = { light: '#8a8a8a', dark: '#9c9c9c' };

/** The colour of an author; past eight authors, and for nobody, a neutral grey. */
export function authorColour(a, dark = false) {
  if (a >= 0 && a < MAX_COLOURED) return (dark ? DARK : LIGHT)[a];
  return dark ? NOBODY.dark : NOBODY.light;
}

const NOBODY_LABEL = {
  [NOT_RECORDED]: 'Not recorded',
  [COPIED_IN]: 'Copied in from before live editing',
  [RESTORED]: 'Put back from an earlier version',
  [DISPUTED]: 'Disputed (two accounts used one editor session)',
};

/** What to call an author in the view. */
export function authorName(authorship, a) {
  if (a < 0) return NOBODY_LABEL[a] || 'Not recorded';
  const author = authorship?.authors?.[a];
  return author?.name || 'A former member';
}

export const isUsable = (authorship) => authorship?.version === 1 && Array.isArray(authorship.blocks) && Array.isArray(authorship.authors);

/** [[author, length]] of one block's flat runs. */
export function pairs(runs = []) {
  const out = [];
  for (let i = 0; i + 1 < runs.length; i += 2) out.push([runs[i], runs[i + 1]]);
  return out;
}

/**
 * Who wrote how much of the submitted text. Shares are of all the text, so the part nobody is
 * credited with shows too, and nothing adds up to more than 100.
 */
export function summarize(authorship) {
  const chars = new Map(); // author -> characters in the final text
  let total = 0;
  for (const block of authorship.blocks) {
    for (const [a, length] of pairs(block.runs)) {
      chars.set(a, (chars.get(a) || 0) + length);
      total += length;
    }
  }
  const share = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  const people = authorship.authors.map((author, a) => ({
    a,
    name: authorName(authorship, a),
    chars: chars.get(a) || 0,
    share: share(chars.get(a) || 0),
    inserted: author.inserted || 0,
    sessions: author.sessions || 0,
    bulk: author.bulk || 0,
  }));
  const nobody = [NOT_RECORDED, COPIED_IN, RESTORED, DISPUTED]
    .filter((a) => chars.get(a))
    .map((a) => ({ a, name: authorName(authorship, a), chars: chars.get(a), share: share(chars.get(a)) }));
  return { total, people: people.sort((x, y) => y.chars - x.chars || x.a - y.a), nobody };
}

/** Per section: its title, owner and who wrote how much of it. sections = the report's sections. */
export function sectionBreakdown(authorship, sections = []) {
  const out = new Map();
  for (const block of authorship.blocks) {
    if (block.title) continue;
    const key = block.section ?? 0;
    if (!out.has(key)) {
      const s = sections?.[key] || {};
      out.set(key, { section: key, title: s.title || (sections?.length ? 'Untitled section' : 'Whole document'), ownerId: s.ownerId || null, ownerName: s.ownerName || null, total: 0, by: new Map() });
    }
    const row = out.get(key);
    for (const [a, length] of pairs(block.runs)) {
      row.total += length;
      row.by.set(a, (row.by.get(a) || 0) + length);
    }
  }
  return [...out.values()].map((row) => ({
    ...row,
    by: [...row.by.entries()].map(([a, chars]) => ({ a, chars, share: row.total ? Math.round((chars / row.total) * 100) : 0 })).sort((x, y) => y.chars - x.chars),
  }));
}

/**
 * How to split one block's text nodes by author. lengths = each text node's length in order;
 * returns, per node, [{ start, end, a }]. Null when the lengths don't add up to the block's
 * length: then the HTML is not what the server counted, and nothing is coloured.
 */
export function segmentsFor(lengths, block) {
  const total = lengths.reduce((s, n) => s + n, 0);
  if (total !== block.n) return null;
  const runs = pairs(block.runs);
  const out = lengths.map(() => []);
  let r = 0;
  let left = runs[0]?.[1] ?? 0;
  lengths.forEach((length, i) => {
    let at = 0;
    while (at < length && r < runs.length) {
      const take = Math.min(left, length - at);
      if (take > 0) {
        const last = out[i][out[i].length - 1];
        if (last && last.a === runs[r][0] && last.end === at) last.end += take;
        else out[i].push({ start: at, end: at + take, a: runs[r][0] });
      }
      at += take;
      left -= take;
      if (left <= 0) {
        r += 1;
        left = runs[r]?.[1] ?? 0;
      }
    }
  });
  return out;
}

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Paste events recorded by the writers' browsers whose text is in this block. Only what the
 * browser saw is shown: where the text came from is not known.
 */
export function pastesIn(blockText, pasteEvents = []) {
  const text = squash(blockText);
  if (text.length < 12) return [];
  return pasteEvents.filter((event) => {
    const snippet = squash(event.contentSnippet);
    if (snippet.length < 12) return false;
    return text.includes(snippet.slice(0, 60)) || snippet.includes(text.slice(0, 60));
  });
}

/** Everything the side panel shows for one block. */
export function blockDetails(authorship, index, { blockText = '', sections = [], pasteEvents = [] } = {}) {
  const block = authorship.blocks[index];
  if (!block) return null;
  const by = new Map();
  for (const [a, length] of pairs(block.runs)) by.set(a, (by.get(a) || 0) + length);
  const writers = [...by.entries()]
    .map(([a, chars]) => ({ a, name: authorName(authorship, a), chars, share: block.n ? Math.round((chars / block.n) * 100) : 0 }))
    .sort((x, y) => y.chars - x.chars);
  const section = sections?.[block.section ?? 0] || null;
  const origin = typeof block.origin === 'number' ? block.origin : null;
  return {
    index,
    isTitle: Boolean(block.title),
    length: block.n,
    section: section ? { title: section.title || 'Untitled section', ownerId: section.ownerId || null, ownerName: section.ownerName || null } : null,
    writers,
    origin: origin === null ? null : { a: origin, name: authorName(authorship, origin) },
    later: writers.filter((w) => w.a >= 0 && w.a !== origin).map((w) => ({ a: w.a, name: w.name })),
    from: block.from || null,
    to: block.to || null,
    pastes: pastesIn(blockText, pasteEvents).map((e) => ({
      userId: e.userId || null,
      userName: e.userName || null,
      words: String(e.contentSnippet || '').split(/\s+/).filter(Boolean).length,
      at: e.timestamp || null,
    })),
    // Is the section owner among the people who wrote it? Owning a section is not writing it.
    ownerWrote: section?.ownerId ? writers.some((w) => authorship.authors[w.a]?.uid === section.ownerId) : null,
  };
}
