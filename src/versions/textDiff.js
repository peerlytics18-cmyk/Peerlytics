// What changed between two texts (PEER-50), by paragraph and then by word. Pure functions.

/**
 * The shortest way from list a to list b (Myers): [{ type: 'same' | 'del' | 'ins', items }].
 * Past `max` changes the middle is given as one replacement, so a rewritten document stays fast.
 */
export function diffList(a, b, { max = 1200 } = {}) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const out = [];
  const add = (type, items) => {
    if (!items.length) return;
    const last = out[out.length - 1];
    if (last?.type === type) last.items.push(...items);
    else out.push({ type, items: [...items] });
  };
  add('same', a.slice(0, start));
  for (const op of middle(a.slice(start, endA), b.slice(start, endB), max)) add(op.type, op.items);
  add('same', a.slice(endA));
  return out;
}

function middle(a, b, max) {
  const whole = [{ type: 'del', items: a }, { type: 'ins', items: b }];
  if (!a.length || !b.length) return whole;
  const limit = Math.min(max, a.length + b.length);
  const v = new Int32Array(2 * limit + 3);
  const at = (k) => k + limit + 1;
  const trace = [];
  let found = -1;
  for (let d = 0; d <= limit && found < 0; d += 1) {
    trace.push(v.slice(at(-d) - 1, at(d) + 2)); // only the diagonals this step can read
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[at(k - 1)] < v[at(k + 1)]) ? v[at(k + 1)] : v[at(k - 1)] + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      v[at(k)] = x;
      if (x >= a.length && y >= b.length) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return whole;
  const ops = [];
  let x = a.length;
  let y = b.length;
  for (let d = found; d > 0; d -= 1) {
    const row = trace[d];
    const get = (k) => row[k + d + 1];
    const k = x - y;
    const down = k === -d || (k !== d && get(k - 1) < get(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = get(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x -= 1;
      y -= 1;
      ops.push({ type: 'same', items: [a[x]] });
    }
    if (down) ops.push({ type: 'ins', items: [b[prevY]] });
    else ops.push({ type: 'del', items: [a[prevX]] });
    x = prevX;
    y = prevY;
  }
  while (x > 0) {
    x -= 1;
    ops.push({ type: 'same', items: [a[x]] });
  }
  return ops.reverse();
}

const paragraphs = (text) => String(text || '').split(/\n+/).filter((p) => p.trim());
const words = (text) => text.match(/\s+|[^\s]+/g) || [];

/**
 * Two texts -> paragraphs to show: [{ type: 'same' | 'changed', parts: [{ type, text }] }].
 * In a changed paragraph, 'del' is only in the old text and 'ins' only in the new one.
 */
export function diffText(before, after) {
  const out = [];
  const ops = diffList(paragraphs(before), paragraphs(after));
  for (let i = 0; i < ops.length; i += 1) {
    const { type, items } = ops[i];
    if (type === 'same') {
      items.forEach((text) => out.push({ type: 'same', parts: [{ type: 'same', text }] }));
      continue;
    }
    // Old and new paragraphs at the same place are compared word by word.
    const next = ops[i + 1];
    const pair = next && next.type !== 'same' && next.type !== type ? next.items : [];
    if (pair.length) i += 1;
    const [olds, news] = type === 'del' ? [items, pair] : [pair, items];
    for (let n = 0; n < Math.max(olds.length, news.length); n += 1) {
      const parts = diffList(words(olds[n] || ''), words(news[n] || '')).map((p) => ({ type: p.type, text: p.items.join('') }));
      out.push({ type: 'changed', parts });
    }
  }
  return out;
}

/** How many words were added and removed. */
export function diffCounts(blocks) {
  const count = (type) => blocks.reduce((n, b) => n + b.parts.reduce((m, p) => m + (p.type === type ? words(p.text).filter((w) => w.trim()).length : 0), 0), 0);
  return { added: count('ins'), removed: count('del') };
}
