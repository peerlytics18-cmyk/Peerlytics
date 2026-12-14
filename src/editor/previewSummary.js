// Merge & Preview (PEER-33): what the whole document looks like before it is handed in, and
// what still needs doing. Pure, so it runs under node:test.
import { STATUS_LABELS } from '../utils/sections.js';

const quote = (title) => `“${title}”`;

/** "A", "A and B", "A, B and C", "A, B, C and 2 more". */
export function listTitles(titles, max = 3) {
  const shown = titles.slice(0, max).map(quote);
  const rest = titles.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  if (shown.length < 2) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

/**
 * sections: in outline order (useSections), tabs: the export's [{ id, wordCount }].
 * Returns { count, words, rows: [{ id, number, title, depth, owner, status, statusLabel, words }],
 * warnings: [string] }. Without sections (one body), rows and warnings are empty.
 */
export function previewSummary(sections = [], tabs = [], { uid = null, words = null } = {}) {
  const wordsOf = new Map((tabs || []).map((t) => [t.id, t.wordCount || 0]));
  const rows = (sections || []).map((s) => ({
    id: s.id,
    number: s.number,
    title: s.title,
    depth: s.depth || 0,
    owner: s.ownerId ? (s.ownerId === uid ? 'You' : s.ownerName || 'Member') : 'No owner',
    status: s.status || 'draft',
    statusLabel: STATUS_LABELS[s.status] || STATUS_LABELS.draft,
    words: wordsOf.get(s.id) ?? 0,
  }));
  const total = words ?? rows.reduce((n, r) => n + r.words, 0);
  const warnings = [];
  if (rows.length > 1) {
    const empty = rows.filter((r) => r.words === 0).map((r) => r.title);
    if (empty.length) warnings.push(`${empty.length === 1 ? `${listTitles(empty)} is empty.` : `${empty.length} sections are empty: ${listTitles(empty)}.`}`);
    const notDone = rows.filter((r) => r.status !== 'done').map((r) => r.title);
    if (notDone.length) {
      warnings.push(
        notDone.length === 1
          ? `${listTitles(notDone)} is not marked Done.`
          : `${notDone.length} sections are not marked Done: ${listTitles(notDone)}.`
      );
    }
    const unowned = rows.filter((r) => r.owner === 'No owner').map((r) => r.title);
    if (unowned.length) warnings.push(`${unowned.length === 1 ? `${listTitles(unowned)} has` : `${unowned.length} sections have`} no owner.`);
  }
  return { count: rows.length, words: total, rows, warnings };
}
