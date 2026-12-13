// Pictures in documents (PEER-31). There is no Firebase Storage, so a picture is kept inside
// the document as a compressed data: URL. A document's HTML is saved in one Firestore
// document (1 MiB at most, together with its plain text), so pictures share a fixed budget.

export const MAX_IMAGE_BYTES = 250 * 1024; // one picture, after compression
export const MAX_IMAGES_BYTES = 600 * 1024; // all pictures in one document or tab
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024; // the file picked, before compression
const MAX_SIDE = 1400;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** How many characters of picture data a ProseMirror document already holds. */
export function imageBytes(doc) {
  let total = 0;
  doc.descendants((node) => {
    if (node.type.name === 'image') total += String(node.attrs.src || '').length;
  });
  return total;
}

/** null when a picture of `size` characters still fits, otherwise the reason it doesn't. */
export function imageFitError(doc, size) {
  if (size > MAX_IMAGE_BYTES) return 'This picture is too large even after compressing it. Try a smaller one.';
  if (imageBytes(doc) + size > MAX_IMAGES_BYTES) return 'This document has no room for more pictures. Remove one or use a smaller picture.';
  return null;
}

export function checkImageFile(file) {
  if (!file) return 'No file was chosen.';
  if (!TYPES.includes(file.type)) return 'Choose a PNG, JPEG, WebP or GIF picture.';
  if (file.size > MAX_SOURCE_BYTES) return 'That file is over 15 MB. Choose a smaller picture.';
  return null;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file could not be read as a picture.'));
    };
    img.src = url;
  });
}

/**
 * A picture file -> a data: URL no larger than MAX_IMAGE_BYTES: scaled to at most 1400 px
 * and re-encoded (WebP, falling back to JPEG), lowering the quality until it fits.
 * Browser only.
 */
export async function compressImage(file) {
  const problem = checkImageFile(file);
  if (problem) throw new Error(problem);
  const img = await loadImage(file);
  let scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    // Transparent PNGs become white, not black, as JPEG.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const quality = 0.82 - attempt * 0.1;
    let url = canvas.toDataURL('image/webp', quality);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= MAX_IMAGE_BYTES) return url;
    scale *= 0.75;
  }
  throw new Error('This picture is too large even after compressing it. Try a smaller one.');
}
