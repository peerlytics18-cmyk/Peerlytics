import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffCounts, diffList, diffText } from './textDiff.js';

const side = (ops, gone) => ops.filter((o) => o.type !== gone).flatMap((o) => o.items);

test('the parts always add up to both lists, and the diff is the shortest', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 300; i += 1) {
    const a = Array.from({ length: rnd(12) }, () => 'abc'[rnd(3)]);
    const b = Array.from({ length: rnd(12) }, () => 'abc'[rnd(3)]);
    const ops = diffList(a, b);
    assert.deepEqual(side(ops, 'ins'), a);
    assert.deepEqual(side(ops, 'del'), b);
    const lcs = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let x = 1; x <= a.length; x += 1) for (let y = 1; y <= b.length; y += 1) lcs[x][y] = a[x - 1] === b[y - 1] ? lcs[x - 1][y - 1] + 1 : Math.max(lcs[x - 1][y], lcs[x][y - 1]);
    assert.equal(ops.filter((o) => o.type === 'same').reduce((n, o) => n + o.items.length, 0), lcs[a.length][b.length]);
  }
});

test('a changed word is shown inside its paragraph', () => {
  const blocks = diffText('One.\n\nRain shapes the valley.\n\nEnd.', 'One.\n\nRain feeds the green valley.\n\nEnd.');
  assert.deepEqual(blocks.map((b) => b.type), ['same', 'changed', 'same']);
  const text = (gone) => blocks[1].parts.filter((p) => p.type !== gone).map((p) => p.text).join('');
  assert.equal(text('ins'), 'Rain shapes the valley.');
  assert.equal(text('del'), 'Rain feeds the green valley.');
  assert.deepEqual(diffCounts(blocks), { added: 2, removed: 1 });
});

test('added and removed paragraphs, equal texts and a complete rewrite', () => {
  assert.deepEqual(diffCounts(diffText('A b.', 'A b.\n\nC d e.')), { added: 3, removed: 0 });
  assert.deepEqual(diffCounts(diffText('A b.\n\nC d e.', 'A b.')), { added: 0, removed: 3 });
  assert.ok(diffText('Same.', 'Same.').every((b) => b.type === 'same'));
  const many = (w) => Array.from({ length: 5000 }, (_, i) => `${w}${i}`);
  const started = performance.now();
  assert.equal(diffList(many('a'), many('b')).length, 2);
  assert.ok(performance.now() - started < 3000);
});
