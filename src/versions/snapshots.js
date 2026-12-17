// Earlier versions of a section (PEER-50), kept in groups/{g}/files/{f}/snapshots. A version is
// the section's HTML with each picture taken out and stored once in snapshotImages, so many
// versions of a document with pictures stay small. Ids are hashes of the content: the same
// text is kept once, and a picture that doesn't match its id is not used.
import { wordCount } from '../editor/docStatus.js';

export const AUTO_EVERY_MS = 10 * 60_000; // while someone writes
export const MAX_VERSION_NAME = 80;
export const MAX_SNAPSHOT_HTML = 600_000; // firestore.rules
const PICTURE = /src="(data:image\/[^"]+)"/g;
const HOLDER = /<img\b[^>]*\bsrc="#img-([0-9a-f]{64})"[^>]*>/g;

export async function hash(text) {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** HTML -> { html with #img-<hash> in place of pictures, images: { hash: src } }. */
export async function packHtml(html) {
  const images = {};
  const ids = new Map();
  for (const [, src] of html.matchAll(PICTURE)) {
    if (ids.has(src)) continue;
    const id = await hash(src);
    ids.set(src, id);
    images[id] = src;
  }
  return { html: html.replace(PICTURE, (_all, src) => `src="#img-${ids.get(src)}"`), images };
}

export const imageIds = (html) => [...new Set([...html.matchAll(HOLDER)].map((m) => m[1]))];

/** Put the pictures back. One that is missing or not what its id says is left out and counted. */
export async function unpackHtml(html, images) {
  const good = new Set();
  for (const id of imageIds(html)) {
    if (/^data:image\/[^"<>]+$/.test(images[id] || '') && (await hash(images[id])) === id) good.add(id);
  }
  let missing = 0;
  const out = html.replace(HOLDER, (tag, id) => {
    if (good.has(id)) return tag.replace(`#img-${id}`, images[id]);
    missing += 1;
    return '';
  });
  return { html: out, missing };
}

/** What is stored: { id, data, images }, or null when there is nothing to keep. */
export async function makeSnapshot({ sectionId, kind = 'auto', name = '', html, text, uid, userName }) {
  if (!text?.trim() && !/<img\b/.test(html || '')) return null;
  const packed = await packHtml(html);
  if (packed.html.length > MAX_SNAPSHOT_HTML) throw new Error('This section is too long to keep a version of.');
  const label = kind === 'named' ? name.replace(/\s+/g, ' ').trim().slice(0, MAX_VERSION_NAME) : '';
  const id = (await hash(JSON.stringify([sectionId, label, packed.html]))).slice(0, 40);
  return {
    id,
    images: packed.images,
    data: { sectionId, kind, name: label, html: packed.html, text: text.slice(0, 300_000), words: wordCount(text), by: uid, byName: userName.slice(0, 100) },
  };
}

export const versionLabel = (v) => v.name || (v.kind === 'before' ? 'Before an older version was restored' : 'Saved automatically');
