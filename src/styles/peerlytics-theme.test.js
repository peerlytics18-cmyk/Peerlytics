// The page backgrounds stay on the logo's palette, in both themes, and never animate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('./peerlytics-theme.css', import.meta.url), 'utf8');
const variable = (name) => {
  const match = css.match(new RegExp(`--${name}:([\\s\\S]*?);\\s*(?:--|})`));
  assert.ok(match, `--${name} is missing`);
  return match[1];
};

test('both themes define a full page background that stays in place', () => {
  for (const name of ['pl-page-light', 'pl-page-dark']) {
    const value = variable(name);
    assert.match(value, /linear-gradient/);
    assert.match(value, /data:image\/svg\+xml/);
    assert.match(value, /fixed/);
  }
});

test('the art only uses the logo greens', () => {
  for (const name of ['pl-page-light', 'pl-page-dark']) {
    const decoded = decodeURIComponent(variable(name).match(/data:image\/svg\+xml,([^"]+)"/)[1]);
    const colours = [...decoded.matchAll(/(?:fill|stroke)='([^']+)'/g)].map((m) => m[1]).filter((c) => c !== 'none');
    assert.ok(colours.length > 0);
    for (const colour of colours) {
      assert.match(colour, /^(#66BA96|#7EC084|rgba\(102,186,150,[\d.]+\)|rgba\(126,192,132,[\d.]+\))$/);
    }
  }
});

test('the backgrounds have no animation', () => {
  for (const name of ['pl-page-light', 'pl-page-dark']) {
    assert.doesNotMatch(variable(name), /animation|<animate/);
  }
});

test('PEER-43: the art is only soft waves, without the line-and-dot shapes', () => {
  for (const name of ['pl-page-light', 'pl-page-dark']) {
    const decoded = decodeURIComponent(variable(name).match(/data:image\/svg\+xml,([^"]+)"/)[1]);
    assert.doesNotMatch(decoded, /<line|<circle/);
    for (const [, alpha] of decoded.matchAll(/rgba\([\d,]+,([\d.]+)\)/g)) assert.ok(Number(alpha) <= 0.09, alpha);
  }
});

test('PEER-43: on a phone the sidebar slides over the page and the menu button shows', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.ok(phone.length > 30, 'phone rules exist');
  assert.match(phone, /\.pl-only-phone \{ display: inline-flex !important; \}/);
  assert.match(phone, /\.pl-sidebar \{[^}]*position: fixed;[^}]*transform: translateX\(-100%\)/);
  assert.match(phone, /\.pl-sidebar\.pl-sidebar-open \{ transform: none;/);
  assert.match(css, /^\.pl-only-phone \{ display: none !important; \}/m);
});
