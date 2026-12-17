// Sanitise student-written HTML before it is rendered with dangerouslySetInnerHTML (audit S3).
// A student can write any `html` into documents/{fileId} straight through the Firestore SDK,
// so nothing stored there is trusted. The allow-list matches what the editor produces
// (src/editor/schema.js) plus the report card's <mark> badges.
// Pictures are allowed only as data: URLs, which the editor makes when a picture is added.
// An <img> pointing at another site would leak the lecturer's IP, so its src is dropped.
import createDOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'div', 'span',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'sub', 'sup', 'mark',
  'code', 'pre', 'blockquote',
  'ul', 'ol', 'li',
  'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'img',
];

// data-* attributes (inert, used by the highlight marks) stay allowed by DOMPurify's default.
const ALLOWED_ATTR = ['href', 'title', 'style', 'class', 'colspan', 'rowspan', 'start', 'src', 'alt'];

// CSS that can fetch or run something: url(), legacy IE expression(), @import, behavior.
const UNSAFE_CSS = /url\s*\(|expression\s*\(|@import|behavior\s*:|javascript:/i;
// The only picture sources kept: inline PNG, JPEG, GIF or WebP data (same as the editor).
const SAFE_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

/** True for a picture the sanitiser keeps: an inline PNG, JPEG, GIF or WebP data: URL. */
export function isSafeImageSrc(src) {
  return SAFE_IMAGE.test(String(src || ''));
}

/** Build a sanitiser for a given window (the browser's, or jsdom's in tests). */
export function makeSanitizer(win) {
  const purify = createDOMPurify(win);
  purify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName === 'style' && UNSAFE_CSS.test(data.attrValue)) data.keepAttr = false;
    if (data.attrName === 'src' && !SAFE_IMAGE.test(data.attrValue)) data.keepAttr = false;
  });
  purify.addHook('afterSanitizeAttributes', (node) => {
    // A picture without a safe inline source is removed altogether.
    if (node.tagName === 'IMG' && !node.hasAttribute('src')) {
      node.parentNode?.removeChild(node);
      return;
    }
    // Links open in a new tab without giving the new page a handle on ours. A link to a place
    // inside the document (a citation, PEER-49) stays here.
    if (node.tagName === 'A' && node.getAttribute('href')?.startsWith('#')) {
      node.removeAttribute('target');
    } else if (node.tagName === 'A' && node.hasAttribute('href')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer nofollow');
    }
  });
  return (html) =>
    purify.sanitize(String(html ?? ''), {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ADD_ATTR: ['target', 'rel'],
      // Plain numbers: without this DOMPurify checks them as addresses and drops them.
      ADD_URI_SAFE_ATTR: ['colspan', 'rowspan', 'start'],
      ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#)/i,
    });
}

let browserSanitizer = null;

/** Sanitise HTML for rendering in the browser. Returns '' if there is no DOM. */
export function sanitizeHtml(html) {
  if (typeof window === 'undefined') return '';
  if (!browserSanitizer) browserSanitizer = makeSanitizer(window);
  return browserSanitizer(html);
}
