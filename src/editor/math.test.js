import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasMath, loadMath, renderMath } from './math.js';

test('LaTeX becomes MathML; what cannot be read gives null', async () => {
  assert.equal(renderMath('x'), null, 'not loaded yet');
  await loadMath();
  assert.match(renderMath('\\frac{a}{b}'), /^<math[^>]*><mfrac>/);
  assert.equal(renderMath('\\frac{a}{'), null);
  assert.equal(renderMath('\\nonsense'), null);
  assert.equal(renderMath('  '), null);
});

test('equation text can not add markup or links', async () => {
  await loadMath();
  const out = renderMath('\\text{<img src=x onerror=alert(1)>}');
  assert.ok(!out.includes('<img'));
  assert.ok(!/href/.test(renderMath('\\href{javascript:alert(1)}{x}') || ''));
  assert.equal(hasMath('<a href="#eq-abcdef1">x</a>'), true);
  assert.equal(hasMath('<p>x</p>'), false);
});
