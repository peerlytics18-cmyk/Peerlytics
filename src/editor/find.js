// Find and replace in the text on screen (PEER-48). Matches are drawn as decorations, so nothing
// is written to the document until something is replaced.
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

export const findKey = new PluginKey('find');
/** On transactions made by a tool, so replacing is not recorded as a paste (WorkspaceEditor). */
export const TOOL = 'peer:tool';
const MAX_MATCHES = 2000;
export const MAX_REPLACE = 100;

export function findMatches(doc, query, matchCase = false) {
  if (!query) return [];
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu');
  const out = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // A line break or other inline node takes one position, and one character here.
    const text = node.textBetween(0, node.content.size, null, '\ufffc');
    for (const m of text.matchAll(re)) {
      if (out.length >= MAX_MATCHES) break;
      out.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length });
    }
    return false;
  });
  return out;
}

function build(doc, { query, matchCase, index }) {
  const matches = findMatches(doc, query, matchCase);
  const at = matches.length ? Math.min(Math.max(0, index), matches.length - 1) : 0;
  const decorations = DecorationSet.create(doc, matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === at ? 'pe-found is-current' : 'pe-found' })));
  return { query, matchCase, index: at, matches, decorations };
}
const EMPTY = { query: '', matchCase: false, index: 0, matches: [], decorations: DecorationSet.empty };

export function findPlugin() {
  return new Plugin({
    key: findKey,
    state: {
      init: () => EMPTY,
      apply(tr, value, _old, state) {
        const meta = tr.getMeta(findKey);
        if (!meta && (!tr.docChanged || !value.query)) return value;
        const next = { ...value, ...(meta || {}) };
        return next.query ? build(state.doc, next) : EMPTY;
      },
    },
    props: { decorations: (state) => findKey.getState(state).decorations },
  });
}

const show = (tr, match) => (match ? tr.setSelection(TextSelection.create(tr.doc, match.from, match.to)).scrollIntoView() : tr);

/** Search for something new, starting at the cursor. */
export function search(query, matchCase) {
  return (state, dispatch) => {
    const matches = findMatches(state.doc, query, matchCase);
    const index = Math.max(0, matches.findIndex((m) => m.from >= state.selection.from));
    dispatch?.(show(state.tr.setMeta(findKey, { query, matchCase, index }), matches[index]));
    return true;
  };
}

/** The next (1) or previous (-1) match, going round at the ends. */
export function findStep(step) {
  return (state, dispatch) => {
    const { matches, index } = findKey.getState(state);
    if (!matches.length) return false;
    const next = (index + step + matches.length) % matches.length;
    dispatch?.(show(state.tr.setMeta(findKey, { index: next }), matches[next]));
    return true;
  };
}

const replace = (tr, { from, to }, text) => (text ? tr.insertText(text, from, to) : tr.delete(from, to));

export function replaceCurrent(text) {
  return (state, dispatch) => {
    const { matches, index } = findKey.getState(state);
    if (!matches[index]) return false;
    dispatch?.(replace(state.tr, matches[index], String(text).slice(0, MAX_REPLACE)).setMeta(TOOL, true).setMeta(findKey, { index }));
    return true;
  };
}

export function replaceAll(text) {
  return (state, dispatch) => {
    const { matches } = findKey.getState(state);
    if (!matches.length) return false;
    const tr = state.tr.setMeta(TOOL, true);
    for (const m of [...matches].reverse()) replace(tr, m, String(text).slice(0, MAX_REPLACE));
    dispatch?.(tr);
    return true;
  };
}
