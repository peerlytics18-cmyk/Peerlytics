// The website's security headers on Firebase Hosting.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { hosting } = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
const headerNames = (rule) => rule.headers.map((h) => h.key);

test('every page says not to guess content types and limits the referrer', () => {
  const everywhere = hosting.headers.find((rule) => rule.source === '**');
  assert.deepEqual(headerNames(everywhere).sort(), ['Referrer-Policy', 'X-Content-Type-Options']);
});

test('framing is refused everywhere except Firebase Auth, which runs in a frame', () => {
  const rule = hosting.headers.find((r) => headerNames(r).includes('X-Frame-Options'));
  assert.equal(rule.source, '!/__/**');
  assert.equal(rule.headers[0].value, 'DENY');
});

test('PEER-53: pages carry the Content Security Policy from src/utils/csp.js with the live addresses', async () => {
  const { buildCsp, LIVE } = await import('../src/utils/csp.js');
  const rule = hosting.headers.find((r) => r.source === '!/__/**');
  const csp = rule.headers.find((h) => h.key === 'Content-Security-Policy')?.value;
  assert.equal(csp, buildCsp(LIVE));
  for (const part of ["script-src 'self' https://apis.google.com;", "object-src 'none'", "frame-ancestors 'none'", 'wss://peerlytics-api.onrender.com']) {
    assert.ok(csp.includes(part), part);
  }
  assert.equal(/script-src[^;]*unsafe-(inline|eval)/.test(csp), false, 'no inline or eval scripts');
});

test('PEER-43: the push service worker is always fetched fresh, so a fix reaches every device', () => {
  const rule = hosting.headers.find((r) => r.source === '/push-sw.js');
  assert.deepEqual(rule.headers, [{ key: 'Cache-Control', value: 'no-cache' }]);
});
