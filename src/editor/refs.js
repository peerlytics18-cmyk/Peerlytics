// Citations, footnotes and equations in the editor (PEER-49). They are links to a place inside
// the document (utils/citations.js); here they are found, drawn and edited. A footnote and an
// equation act as one thing: Backspace and Delete take all of it.
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { citeReading, citeStyleOf, citeTextIn, insideLink, referenceTextIn, updateCiteText } from '../utils/citations.js';
import { TOOL } from './find.js';
import { loadMath, renderMath } from './math.js';

export const refsKey = new PluginKey('refs');

/** Every citation, footnote and equation: [{ kind, ids, href, from, to, text }]. */
export function insideRanges(doc) {
  const out = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    node.forEach((child, offset) => {
      const href = child.marks.find((m) => m.type.name === 'link')?.attrs.href;
      const link = child.isText ? insideLink(href) : null;
      if (!link) return;
      const from = pos + 1 + offset;
      const last = out[out.length - 1];
      // Bold on part of it splits it into several pieces of text.
      if (last && last.to === from && last.href === href && link.kind !== 'fn') {
        last.to += child.nodeSize;
        last.text += child.text;
      } else out.push({ ...link, href, from, to: from + child.nodeSize, text: child.text });
    });
    return false;
  });
  return out;
}

function equationWidget(latex) {
  return () => {
    const el = document.createElement('span');
    el.className = 'pe-eq';
    el.title = 'Equation: click to change';
    const math = renderMath(latex);
    if (math) el.innerHTML = math; // made by Temml from text, see math.js
    else el.textContent = latex;
    return el;
  };
}

function build(doc, refs, ready, style = 'apa') {
  const ranges = insideRanges(doc);
  const list = [];
  for (const r of ranges) {
    if (r.kind === 'eq') {
      list.push(
        Decoration.inline(r.from, r.to, { class: 'pe-eq-src' }),
        Decoration.widget(r.to, equationWidget(r.text), { side: -1, marks: [], key: `eq-${ready}-${r.text}` })
      );
    } else if (r.kind === 'fn') {
      list.push(Decoration.inline(r.from, r.to, { class: 'pe-fn', title: refs?.notes[r.ids[0]] || 'This footnote has no text' }));
    } else {
      const known = r.ids.map((id) => refs?.sources[id]).filter(Boolean);
      list.push(Decoration.inline(r.from, r.to, { class: 'pe-cite', title: known.map((s) => referenceTextIn(s, style)).join('\n') || 'This source is no longer in the list' }));
    }
  }
  return { refs, ready, style, ranges, decorations: DecorationSet.create(doc, list) };
}

/** `onOpen.current(range)` is called when a footnote or an equation is clicked. */
export function refsPlugin(onOpen = { current: null }) {
  return new Plugin({
    key: refsKey,
    state: {
      init: (_config, state) => build(state.doc, null, false),
      apply(tr, value, _old, state) {
        const meta = tr.getMeta(refsKey);
        if (!meta && !tr.docChanged) return value;
        return build(state.doc, meta?.refs !== undefined ? meta.refs : value.refs, meta?.ready ?? value.ready, meta?.style ?? value.style);
      },
    },
    view: () => {
      let asked = false;
      const check = (view) => {
        if (asked || !refsKey.getState(view.state).ranges.some((r) => r.kind === 'eq')) return;
        asked = true;
        loadMath().then(
          () => {
            if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(refsKey, { ready: true }).setMeta('addToHistory', false));
          },
          () => {} // the LaTeX text shows
        );
      };
      return { update: check };
    },
    props: {
      decorations: (state) => refsKey.getState(state).decorations,
      handleDOMEvents: {
        click(view, event) {
          const el = event.target.closest?.('.pe-eq, .pe-fn, .pe-cite');
          if (!el) return false;
          event.preventDefault(); // a read-only page would follow the link
          const kind = el.classList.contains('pe-eq') ? 'eq' : el.classList.contains('pe-fn') ? 'fn' : 'cite';
          if (kind === 'cite' || !view.editable) return false;
          const pos = view.posAtDOM(el, 0);
          const range = refsKey.getState(view.state).ranges.find((r) => r.kind === kind && r.from <= pos && r.to >= pos);
          if (!range || !onOpen.current) return false;
          onOpen.current(range);
          return true;
        },
      },
    },
  });
}

/** The citation the cursor is in, or null. */
export function citeAt(state) {
  const { from, to } = state.selection;
  return refsKey.getState(state)?.ranges.find((r) => r.kind === 'cite' && r.from <= from && r.to >= to && (from !== to || (r.from < from && r.to > from))) || null;
}

/** Put a citation, footnote or equation after the selection, or in place of `range`. */
export function putInside(href, text, range = null) {
  return (state, dispatch) => {
    const at = range || { from: state.selection.to, to: state.selection.to };
    const { parent } = state.doc.resolve(at.from);
    if (!insideLink(href) || !text || !parent.inlineContent || parent.type.spec.code) return false;
    if (dispatch) {
      const node = state.schema.text(text, [state.schema.marks.link.create({ href })]);
      const tr = state.tr.replaceWith(at.from, at.to, node);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, at.from + node.nodeSize)).setMeta(TOOL, true).scrollIntoView());
    }
    return true;
  };
}

export const removeInside = (range) => (state, dispatch) => {
  dispatch?.(state.tr.delete(range.from, range.to));
  return true;
};

/** Backspace (-1) or Delete (1) next to a footnote or an equation takes all of it. */
export function deleteInside(side) {
  return (state, dispatch) => {
    const { empty, from } = state.selection;
    const ranges = empty ? refsKey.getState(state)?.ranges || [] : [];
    const range = ranges.find((r) => r.kind !== 'cite' && (side < 0 ? r.from < from && r.to >= from : r.from <= from && r.to > from));
    return range ? removeInside(range)(state, dispatch) : false;
  };
}

/** IEEE numbers: the sources' ids in the order they are first cited in this text. */
export function citeOrder(state) {
  const order = [];
  for (const r of refsKey.getState(state)?.ranges || []) if (r.kind === 'cite') for (const id of r.ids) if (!order.includes(id)) order.push(id);
  return order;
}

/**
 * Write every citation (or only those of `onlyId`) again in a style (PEER-57), keeping whether it
 * reads as part of the sentence and its page. IEEE numbers follow the order in this text.
 */
export function restyleCites(style, sources, onlyId = null) {
  return (state, dispatch) => {
    const order = citeOrder(state).filter((id) => sources[id]);
    const number = (id) => order.indexOf(id) + 1;
    const tr = state.tr;
    for (const r of [...refsKey.getState(state).ranges].reverse()) {
      if (r.kind !== 'cite' || (onlyId && !r.ids.includes(onlyId))) continue;
      const ids = r.ids.filter((id) => sources[id]);
      if (!ids.length) continue;
      const text = citeTextIn(citeStyleOf(style), ids.map((id) => [id, sources[id]]), { ...citeReading(r.text), number });
      if (text !== r.text) tr.replaceWith(r.from, r.to, state.schema.text(text, [state.schema.marks.link.create({ href: r.href })]));
    }
    if (!tr.docChanged) return false;
    dispatch?.(tr.setMeta(TOOL, true));
    return true;
  };
}

/** After a source is corrected, its citations on screen follow. Harvard and IEEE are written again. */
export function refreshCites(id, before, after, style = 'apa', sources = null) {
  if (citeStyleOf(style) !== 'apa' && sources) return restyleCites(style, { ...sources, [id]: after }, id);
  return (state, dispatch) => {
    const tr = state.tr;
    for (const r of [...refsKey.getState(state).ranges].reverse()) {
      if (r.kind !== 'cite' || !r.ids.includes(id)) continue;
      const text = updateCiteText(r.text, before, after);
      if (text !== r.text) tr.replaceWith(r.from, r.to, state.schema.text(text, [state.schema.marks.link.create({ href: r.href })]));
    }
    if (!tr.docChanged) return false;
    dispatch?.(tr.setMeta(TOOL, true));
    return true;
  };
}
