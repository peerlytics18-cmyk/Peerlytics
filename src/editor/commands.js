// Editing commands for the toolbar, the slash menu and keyboard shortcuts. Each one is a
// plain ProseMirror command, (state, dispatch?) => boolean: called without dispatch it only
// says whether it would work, which the toolbar uses to grey out buttons.
import { setBlockType, splitBlockAs, toggleMark as pmToggleMark, wrapIn, lift } from 'prosemirror-commands';
import { liftListItem, sinkListItem, wrapInList } from 'prosemirror-schema-list';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { insideLink } from '../utils/citations.js';
import { BLOCK_DEFAULTS, IMAGE_WIDTHS, LINE_HEIGHTS, MAX_CAPTION, MAX_INDENT, SPACES, safeFontFamily } from './blockStyle.js';
import { safeColor, safeFontSize, safeHref, safeImageSrc } from './schema.js';

// ---- What is active at the cursor ----

export function markActive(state, markType) {
  const { from, $from, to, empty } = state.selection;
  if (empty) return !!markType.isInSet(state.storedMarks || $from.marks());
  return state.doc.rangeHasMark(from, to, markType);
}

/** The attributes of `markType` at the cursor (first one in the selection), or null. */
export function markAttrs(state, markType) {
  const { from, to, empty, $from } = state.selection;
  if (empty) return markType.isInSet(state.storedMarks || $from.marks())?.attrs ?? null;
  let found = null;
  state.doc.nodesBetween(from, to, (node) => {
    if (found) return false;
    const m = markType.isInSet(node.marks);
    if (m) found = m.attrs;
    return true;
  });
  return found;
}

/** The text block the cursor is in: { type, attrs }. */
export function currentBlock(state) {
  const { $from } = state.selection;
  return { type: $from.parent.type, attrs: $from.parent.attrs };
}

export function blockActive(state, nodeType, attrs = {}) {
  const block = currentBlock(state);
  return block.type === nodeType && Object.entries(attrs).every(([k, v]) => block.attrs[k] === v);
}

/** The nearest list around the cursor, or null. */
export function parentList(state) {
  const { $from } = state.selection;
  const s = state.schema.nodes;
  for (let d = $from.depth; d > 0; d -= 1) {
    const node = $from.node(d);
    if (node.type === s.bulletList || node.type === s.orderedList || node.type === s.taskList) return { node, depth: d, pos: $from.before(d) };
  }
  return null;
}

export function inTable(state) {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d -= 1) if ($from.node(d).type.spec.tableRole === 'table') return true;
  return false;
}

// ---- Marks ----

export const toggleMark = (markType, attrs) => pmToggleMark(markType, attrs);

/** Change textStyle attributes (colour, size, font) on the selection, keeping the others. */
function setTextStyle(patch) {
  return (state, dispatch) => {
    const type = state.schema.marks.textStyle;
    const { from, to, empty } = state.selection;
    if (empty) {
      const current = markAttrs(state, type) || {};
      const attrs = { ...current, ...patch };
      if (dispatch) {
        const marks = (state.storedMarks || state.selection.$from.marks()).filter((m) => m.type !== type);
        const keep = attrs.color || attrs.fontSize || attrs.fontFamily ? [...marks, type.create(attrs)] : marks;
        dispatch(state.tr.setStoredMarks(keep));
      }
      return true;
    }
    if (dispatch) {
      const tr = state.tr;
      // Apply per text node so each run keeps its other textStyle attribute.
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isText) return;
        const start = Math.max(pos, from);
        const end = Math.min(pos + node.nodeSize, to);
        const attrs = { ...(type.isInSet(node.marks)?.attrs || { color: null, fontSize: null, fontFamily: null }), ...patch };
        tr.removeMark(start, end, type);
        if (attrs.color || attrs.fontSize || attrs.fontFamily) tr.addMark(start, end, type.create(attrs));
      });
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

export const setTextColor = (color) => setTextStyle({ color: color ? safeColor(color) : null });
export const setFontSize = (size) => setTextStyle({ fontSize: size ? safeFontSize(size) : null });

export const setFontFamily = (name) => setTextStyle({ fontFamily: name ? safeFontFamily(name) : null });

/** Highlighter pen: a colour, or null to remove it. */
export function setMarker(color) {
  return (state, dispatch) => {
    const type = state.schema.marks.marker;
    const { from, to, empty } = state.selection;
    const clean = color ? safeColor(color) : null;
    if (empty) {
      if (dispatch) {
        const marks = (state.storedMarks || state.selection.$from.marks()).filter((m) => m.type !== type);
        dispatch(state.tr.setStoredMarks(clean ? [...marks, type.create({ color: clean })] : marks));
      }
      return true;
    }
    if (dispatch) {
      const tr = state.tr.removeMark(from, to, type);
      if (clean) tr.addMark(from, to, type.create({ color: clean }));
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

/** The extent of the link around the cursor: { from, to, href } or null. */
export function linkRange(state) {
  const type = state.schema.marks.link;
  const { $from } = state.selection;
  const mark = type.isInSet($from.marks()) || ($from.nodeAfter && type.isInSet($from.nodeAfter.marks));
  if (!mark || insideLink(mark.attrs.href)) return null; // a citation is not a link to edit
  // Runs of adjacent text carrying this link; return the one the cursor touches.
  const start = $from.start();
  let run = null;
  let found = null;
  $from.parent.forEach((child, offset) => {
    if (found) return;
    const pos = start + offset;
    const end = pos + child.nodeSize;
    if (mark.isInSet(child.marks)) run = run && run.to === pos ? { from: run.from, to: end } : { from: pos, to: end };
    else {
      if (run && run.from <= $from.pos && run.to >= $from.pos) found = run;
      run = null;
    }
  });
  if (!found && run && run.from <= $from.pos && run.to >= $from.pos) found = run;
  return found ? { ...found, href: mark.attrs.href } : null;
}

/**
 * Add, change or (with an empty href) remove a link. With nothing selected the link text is
 * the address itself, or the existing link under the cursor is changed.
 */
export function setLink(href) {
  return (state, dispatch) => {
    const type = state.schema.marks.link;
    const existing = state.selection.empty ? linkRange(state) : null;
    const from = existing ? existing.from : state.selection.from;
    const to = existing ? existing.to : state.selection.to;
    if (!href) {
      if (dispatch) dispatch(state.tr.removeMark(from, to, type));
      return true;
    }
    const clean = safeHref(href);
    if (!clean) return false;
    if (dispatch) {
      const tr = state.tr;
      if (from === to) {
        tr.insert(from, state.schema.text(clean, [type.create({ href: clean })]));
      } else {
        tr.removeMark(from, to, type).addMark(from, to, type.create({ href: clean }));
      }
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

// ---- Blocks ----

/** The paragraph settings (alignment, spacing, indent, page break) of the block at the cursor. */
function blockSettings(state) {
  const { attrs } = currentBlock(state);
  return Object.fromEntries(Object.keys(BLOCK_DEFAULTS).map((name) => [name, attrs[name] ?? null]));
}

/** Heading 1-3, or paragraph for level 0. Keeps the block's settings. */
export function setHeading(level) {
  return (state, dispatch) => {
    const { heading, paragraph } = state.schema.nodes;
    const keep = blockSettings(state);
    if (!level) return setBlockType(paragraph, keep)(state, dispatch);
    if (blockActive(state, heading, { level })) return setBlockType(paragraph, keep)(state, dispatch);
    return setBlockType(heading, { level, ...keep })(state, dispatch);
  };
}

/** Change settings on every paragraph and heading in the selection; patch may be (attrs) => patch. */
function setBlockSettings(patch) {
  return (state, dispatch) => {
    const { paragraph, heading } = state.schema.nodes;
    const { from, to } = state.selection;
    const tr = state.tr;
    let found = false;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type !== paragraph && node.type !== heading) return true;
      found = true;
      const change = typeof patch === 'function' ? patch(node.attrs) : patch;
      if (Object.entries(change).some(([k, v]) => node.attrs[k] !== v)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...change });
      return false;
    });
    if (!found) return false;
    if (dispatch) dispatch(tr);
    return true;
  };
}

export const setTextAlign = (align) => setBlockSettings({ textAlign: align === 'left' ? null : align });

/** '1', '1.15', '1.5' or '2'; null is the document's normal spacing. */
export const setLineHeight = (value) => setBlockSettings({ lineHeight: LINE_HEIGHTS.includes(value) ? value : null });

/** Space before ('spaceBefore') or after ('spaceAfter') in points; null is normal. */
export const setSpace = (side, value) => setBlockSettings({ [side]: SPACES.includes(value) ? value : null });

/** One step in (1) or out (-1). In a list the item moves a level instead. */
export function changeIndent(step) {
  return (state, dispatch) => {
    const list = parentList(state);
    if (list) {
      const item = list.node.type === state.schema.nodes.taskList ? state.schema.nodes.taskItem : state.schema.nodes.listItem;
      return (step > 0 ? sinkListItem : liftListItem)(item)(state, dispatch);
    }
    if (step < 0 && !currentBlock(state).attrs.indent) return false;
    return setBlockSettings(({ indent }) => ({ indent: Math.min(MAX_INDENT, Math.max(0, (indent || 0) + step)) || null }))(state, dispatch);
  };
}

/** Start the paragraph at the cursor on a new page, or stop doing so. Not inside lists and tables. */
export function togglePageBreak(state, dispatch) {
  const { $from } = state.selection;
  const { paragraph, heading } = state.schema.nodes;
  if ($from.depth !== 1 || ($from.parent.type !== paragraph && $from.parent.type !== heading)) return false;
  if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...$from.parent.attrs, pageBreak: $from.parent.attrs.pageBreak ? null : true }));
  return true;
}

/** Enter: the next paragraph keeps the spacing, indent and alignment, but not the page break. */
export const splitKeepingSettings = splitBlockAs((node, atEnd) => {
  const { paragraph, heading } = node.type.schema.nodes;
  if (node.type !== paragraph && node.type !== heading) return null;
  const { level, ...attrs } = { ...node.attrs, pageBreak: null };
  return node.type === heading && !atEnd ? { type: heading, attrs: { level, ...attrs } } : { type: paragraph, attrs };
});

/** Backspace at the start of a paragraph takes its page break off first, then one indent. */
export function backspaceSettings(state, dispatch) {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0) return false;
  if ($from.parent.attrs.pageBreak) return togglePageBreak(state, dispatch);
  return parentList(state) ? false : changeIndent(-1)(state, dispatch);
}

export function alignmentAt(state) {
  return currentBlock(state).attrs.textAlign || 'left';
}

/** Turn a list on or off, or switch the list around the cursor to another kind. */
export function toggleList(listName) {
  return (state, dispatch) => {
    const s = state.schema.nodes;
    const listType = s[listName];
    const itemType = listName === 'taskList' ? s.taskItem : s.listItem;
    const around = parentList(state);
    if (around && around.node.type === listType) return liftListItem(itemType)(state, dispatch);
    if (around) {
      const aroundItem = around.node.type === s.taskList ? s.taskItem : s.listItem;
      if (aroundItem === itemType) {
        // bullet <-> numbered: same items, just a different list node.
        if (dispatch) dispatch(state.tr.setNodeMarkup(around.pos, listType));
        return true;
      }
      // checklist <-> plain list: lift out, then wrap again.
      if (!dispatch) return true;
      liftListItem(aroundItem)(state, (tr) => {
        const next = state.apply(tr);
        wrapInList(listType)(next, (tr2) => {
          tr2.steps.forEach((step) => tr.step(step));
        });
        dispatch(tr);
      });
      return true;
    }
    return wrapInList(listType)(state, dispatch);
  };
}

export function toggleBlockquote(state, dispatch) {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d -= 1) if ($from.node(d).type === state.schema.nodes.blockquote) return lift(state, dispatch);
  return wrapIn(state.schema.nodes.blockquote)(state, dispatch);
}

export function setCodeBlock(state, dispatch) {
  const { codeBlock, paragraph } = state.schema.nodes;
  if (blockActive(state, codeBlock)) return setBlockType(paragraph)(state, dispatch);
  return setBlockType(codeBlock)(state, dispatch);
}

/** Replace the selection with a block node and put the cursor after it. */
function insertBlock(node) {
  return (state, dispatch) => {
    if (dispatch) {
      const tr = state.tr.replaceSelectionWith(node);
      // Where the new node ends. After a table the cursor is inside its last cell, so walk
      // up to the node itself; after a picture or rule it is already just past it.
      const $sel = tr.selection.$from;
      let after = tr.selection.from;
      for (let d = $sel.depth; d > 0; d -= 1) {
        if ($sel.node(d).type === node.type) {
          after = $sel.after(d);
          break;
        }
      }
      // Make sure there is somewhere to keep typing after a table, picture or rule.
      const $after = tr.doc.resolve(after);
      if (!$after.nodeAfter || !$after.nodeAfter.isTextblock) tr.insert(after, state.schema.nodes.paragraph.create());
      // A new table: start typing in its first cell. Anything else: just after it.
      const target = node.type.spec.tableRole === 'table' ? after - node.nodeSize + 1 : after + 1;
      tr.setSelection(TextSelection.near(tr.doc.resolve(target)));
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

export function insertHorizontalRule(state, dispatch) {
  return insertBlock(state.schema.nodes.horizontalRule.create())(state, dispatch);
}

export const MAX_TABLE_SIZE = 20;

/** A table with a header row. */
export function insertTable(rows = 3, cols = 3) {
  return (state, dispatch) => {
    if (inTable(state)) return false;
    const r = Math.max(1, Math.min(MAX_TABLE_SIZE, Math.floor(rows)));
    const c = Math.max(1, Math.min(MAX_TABLE_SIZE, Math.floor(cols)));
    const { table, tableRow, tableCell, tableHeader, paragraph } = state.schema.nodes;
    const row = (cellType) => tableRow.create(null, Array.from({ length: c }, () => cellType.create(null, paragraph.create())));
    const node = table.create(null, [row(tableHeader), ...Array.from({ length: r - 1 }, () => row(tableCell))]);
    return insertBlock(node)(state, dispatch);
  };
}

export function insertImage(src, alt = '') {
  return (state, dispatch) => {
    const clean = safeImageSrc(src);
    if (!clean) return false;
    return insertBlock(state.schema.nodes.image.create({ src: clean, alt: String(alt).slice(0, 200) }))(state, dispatch);
  };
}

/** The selected picture: { pos, attrs } or null. */
export function selectedImage(state) {
  const { selection } = state;
  return selection instanceof NodeSelection && selection.node.type === state.schema.nodes.image ? { pos: selection.from, attrs: selection.node.attrs } : null;
}

/** Change the selected picture: { width }, { align } or { caption }. It stays selected. */
export function setImage(patch) {
  return (state, dispatch) => {
    const image = selectedImage(state);
    if (!image) return false;
    const next = { ...image.attrs, ...patch };
    next.width = IMAGE_WIDTHS.includes(next.width) && next.width < 100 ? next.width : null;
    next.align = ['left', 'right'].includes(next.align) ? next.align : null;
    next.caption = String(next.caption || '').replace(/\s+/g, ' ').trim().slice(0, MAX_CAPTION) || null;
    if (dispatch) {
      const tr = state.tr.setNodeMarkup(image.pos, undefined, next);
      dispatch(tr.setSelection(NodeSelection.create(tr.doc, image.pos)));
    }
    return true;
  };
}

/** Tick or untick the checklist item at `pos`. */
export function toggleTaskItem(pos) {
  return (state, dispatch) => {
    const node = state.doc.nodeAt(pos);
    if (!node || node.type !== state.schema.nodes.taskItem) return false;
    if (dispatch) dispatch(state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: !node.attrs.checked }));
    return true;
  };
}

/** Mark analysis flags on a read-only view: [{ startIndex, endIndex, highlight, reason, id }]. */
export function applyFlags(state, flags) {
  const type = state.schema.marks.highlight;
  const tr = state.tr;
  const max = state.doc.content.size - 1;
  for (const flag of flags || []) {
    if (flag.startIndex === undefined || flag.endIndex === undefined) continue;
    const from = Math.max(1, flag.startIndex);
    const to = Math.min(max, flag.endIndex);
    if (to <= from) continue;
    tr.addMark(from, to, type.create({ type: flag.highlight === 'red' ? 'ai-generated' : 'plagiarism', reason: flag.reason || '', id: flag.id || '' }));
  }
  return tr;
}
