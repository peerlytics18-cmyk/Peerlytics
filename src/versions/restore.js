// Put an earlier version back in the editor (PEER-50). Only the paragraphs that differ are
// replaced, each in its own change, so the rest keeps its authors, comments and cursors.
import * as Y from 'yjs';
import { diffList } from './textDiff.js';
import { TOOL } from '../editor/find.js';

const MAX_PIECES = 60;

/** [{ from, to, nodes }] that turn `doc` into `next`, last one first. */
export function restoreSteps(doc, next) {
  const list = (d) => d.content.content;
  const key = (node) => JSON.stringify(node.toJSON());
  const ops = diffList(list(doc).map(key), list(next).map(key));
  const steps = [];
  let i = 0;
  let j = 0;
  let pos = 0;
  let open = null;
  for (const { type, items } of ops) {
    if (type === 'same') {
      for (const _ of items) pos += doc.child(i++).nodeSize;
      j += items.length;
      open = null;
      continue;
    }
    if (!open) steps.push((open = { from: pos, to: pos, at: j, nodes: [] }));
    for (const _ of items) {
      if (type === 'del') {
        pos += doc.child(i++).nodeSize;
        open.to = pos;
      } else open.nodes.push(next.child(j++));
    }
  }
  if (steps.length <= MAX_PIECES) return steps.reverse();
  const [first, last] = [steps[0], steps[steps.length - 1]];
  return [{ from: first.from, to: last.to, nodes: list(next).slice(first.at, last.at + last.nodes.length) }];
}

/**
 * Run the steps. `ydoc` is the live document, if any. Returns the clocks of the text this put
 * in, [from, to, ...], which the caller tells the server so nobody is credited with it.
 */
export function restoreDoc(view, next, ydoc = null) {
  const clock = () => (ydoc ? Y.getState(ydoc.store, ydoc.clientID) : 0);
  const ranges = [];
  for (const { from, to, nodes } of restoreSteps(view.state.doc, next)) {
    const before = clock();
    view.dispatch(view.state.tr.replaceWith(from, to, nodes).setMeta(TOOL, true));
    const after = clock();
    if (after > before) {
      if (ranges[ranges.length - 1] === before) ranges[ranges.length - 1] = after;
      else ranges.push(before, after);
    }
  }
  return ranges;
}
