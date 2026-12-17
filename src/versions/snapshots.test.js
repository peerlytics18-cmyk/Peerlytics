import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageIds, makeSnapshot, packHtml, unpackHtml, versionLabel } from './snapshots.js';

const A = 'data:image/png;base64,AAAA';
const B = 'data:image/webp;base64,BBBB';
const HTML = `<p>Hi</p><img src="${A}" alt="one"><img src="${B}"><img src="${A}">`;
const base = { sectionId: 'default', uid: 'u1', userName: 'Pema' };

test('pictures are taken out, stored once and put back', async () => {
  const packed = await packHtml(HTML);
  assert.equal(packed.html.includes('data:'), false);
  assert.deepEqual(Object.values(packed.images), [A, B]);
  assert.equal(imageIds(packed.html).length, 2);
  assert.deepEqual(await unpackHtml(packed.html, packed.images), { html: HTML, missing: 0 });
});

test('a picture that is missing or was swapped is left out', async () => {
  const packed = await packHtml(HTML);
  const [a, b] = imageIds(packed.html);
  const r = await unpackHtml(packed.html, { [a]: B });
  assert.equal(r.missing, 3);
  assert.equal(r.html, '<p>Hi</p>');
  assert.equal((await unpackHtml(packed.html, { [a]: A, [b]: 'javascript:1' })).missing, 1);
});

test('the same text gets the same id; a name makes it its own version', async () => {
  const one = await makeSnapshot({ ...base, html: '<p>Hi there</p>', text: 'Hi there' });
  const two = await makeSnapshot({ ...base, kind: 'before', html: '<p>Hi there</p>', text: 'Hi there' });
  const named = await makeSnapshot({ ...base, kind: 'named', name: '  First   draft ', html: '<p>Hi there</p>', text: 'Hi there' });
  assert.equal(one.id, two.id);
  assert.notEqual(one.id, named.id);
  assert.equal(named.data.name, 'First draft');
  assert.equal(one.data.words, 2);
  assert.equal(await makeSnapshot({ ...base, html: '<p></p>', text: ' ' }), null);
  await assert.rejects(makeSnapshot({ ...base, html: 'x'.repeat(700_000), text: 'x' }), /too long/);
  assert.equal(versionLabel(named.data), 'First draft');
});
