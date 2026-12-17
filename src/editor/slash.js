// Slash menu contents. Pure so it runs under node:test; SlashMenu.jsx draws it.
import { setHeading, toggleList, toggleBlockquote, setCodeBlock, insertTable, insertHorizontalRule } from './commands.js';

const MAX_QUERY = 24;

/**
 * Where the open "/" command is: { from, to, query } or null. A command starts with "/" at
 * the start of a block or after a space, in an empty selection, outside code blocks.
 */
export function slashQuery(state) {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, null, '￼');
  const m = new RegExp(`(^|\\s)/([\\p{L}\\d ]{0,${MAX_QUERY}})$`, 'u').exec(before);
  if (!m) return null;
  const query = m[2];
  if (query.startsWith(' ') || query.includes('  ')) return null;
  const from = $from.pos - query.length - 1;
  return { from, to: $from.pos, query };
}

// `run(state, dispatch, ctx)`: ctx carries what needs the page (the picture picker).
export const SLASH_ITEMS = [
  { id: 'text', label: 'Text', hint: 'Plain paragraph', keywords: 'paragraph normal', run: (s, d) => setHeading(0)(s, d) },
  { id: 'h1', label: 'Heading 1', hint: 'Section title', keywords: 'title big h1', run: (s, d) => setHeading(1)(s, d) },
  { id: 'h2', label: 'Heading 2', hint: 'Sub-section', keywords: 'subtitle h2', run: (s, d) => setHeading(2)(s, d) },
  { id: 'h3', label: 'Heading 3', hint: 'Smaller heading', keywords: 'h3', run: (s, d) => setHeading(3)(s, d) },
  { id: 'bullets', label: 'Bulleted list', hint: 'Simple list', keywords: 'unordered ul points', run: (s, d) => toggleList('bulletList')(s, d) },
  { id: 'numbers', label: 'Numbered list', hint: '1, 2, 3', keywords: 'ordered ol', run: (s, d) => toggleList('orderedList')(s, d) },
  { id: 'checklist', label: 'Checklist', hint: 'Tick boxes', keywords: 'todo task check', run: (s, d) => toggleList('taskList')(s, d) },
  { id: 'quote', label: 'Quote', hint: 'Quoted text', keywords: 'blockquote', run: toggleBlockquote },
  { id: 'code', label: 'Code block', hint: 'Fixed-width text', keywords: 'pre monospace', run: setCodeBlock },
  { id: 'table', label: 'Table', hint: '3 × 3 with a header row', keywords: 'grid rows columns', run: (s, d) => insertTable(3, 3)(s, d) },
  { id: 'divider', label: 'Divider', hint: 'Horizontal line', keywords: 'hr rule line separator', run: insertHorizontalRule },
  { id: 'image', label: 'Picture', hint: 'From your device', keywords: 'image photo figure', needsPage: true, run: (_s, _d, ctx) => ctx?.pickImage?.() ?? false },
  { id: 'cite', label: 'Citation', hint: 'From the group’s sources', keywords: 'source reference apa', needsPage: true, run: (_s, _d, ctx) => ctx?.openRef?.('cite') ?? false },
  { id: 'footnote', label: 'Footnote', hint: 'Numbered at the end', keywords: 'note', needsPage: true, run: (_s, _d, ctx) => ctx?.openRef?.('fn') ?? false },
  { id: 'equation', label: 'Equation', hint: 'Written in LaTeX', keywords: 'math formula latex', needsPage: true, run: (_s, _d, ctx) => ctx?.openRef?.('eq') ?? false },
];

/** Items matching what was typed after "/", best matches first. */
export function filterSlashItems(query, items = SLASH_ITEMS) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return items;
  const scored = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    let score = -1;
    if (label.startsWith(q)) score = 0;
    else if (label.split(/\s+/).some((w) => w.startsWith(q))) score = 1;
    else if (item.keywords.split(/\s+/).some((w) => w.startsWith(q))) score = 2;
    if (score >= 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => a.score - b.score).map((s) => s.item);
}

/** Remove the typed "/command" and run the item. Returns true if it ran. */
export function runSlashItem(view, item, range, ctx) {
  const tr = view.state.tr.delete(range.from, range.to);
  view.dispatch(tr);
  return item.run(view.state, view.dispatch, ctx) !== false;
}
