// Pictures for the Word download (utils/docxExport.js). The editor stores pictures as inline
// data: URLs, often WebP, which Word can't open. In the browser each one is drawn on a canvas
// and saved again as PNG (or JPEG for photos that were JPEG), with its size.
// Only data: pictures the sanitiser would keep are converted; anything else is left out.
import { isSafeImageSrc } from './sanitizeHtml.js';

/** 'jpg' for JPEG data URLs, 'png' for everything else. */
export function wordImageType(src) {
  return /^data:image\/jpe?g[;,]/i.test(String(src)) ? 'jpg' : 'png';
}

/** The distinct pictures worth converting in a parsed HTML body. */
export function imageSources(body) {
  return [...new Set([...body.querySelectorAll('img')].map((img) => img.getAttribute('src') || '').filter(isSafeImageSrc))];
}

async function convertOne(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const type = wordImageType(src);
  const ctx = canvas.getContext('2d');
  if (type === 'jpg') {
    // JPEG has no transparency: put the picture on white, as on the page.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type === 'jpg' ? 'image/jpeg' : 'image/png', 0.9));
  if (!blob) return null;
  return { data: new Uint8Array(await blob.arrayBuffer()), type, width, height };
}

/** src -> { data, type, width, height } for every picture in `body` that could be read. */
export async function convertImages(body, convert = convertOne) {
  const out = new Map();
  for (const src of imageSources(body)) {
    try {
      const image = await convert(src);
      if (image) out.set(src, image);
    } catch {
      // An unreadable picture is left out; the rest of the document still downloads.
    }
  }
  return out;
}
