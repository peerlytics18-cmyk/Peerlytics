// The parts of a sectioned document joined into one, with their titles (PEER-32). Plain
// strings only, so the browser (sectionsExport.js) and the server's hand-in
// (backend/src/submissions/liveContent.js) join them the same way. The HTML keeps the format
// document tabs used (<hN data-tab-id>), so reports and feedback anchors made before sections
// still match.

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const countWords = (text) => String(text || '').split(/\s+/).filter(Boolean).length;

/**
 * Join the parts of a document: parts = [{ id, title, depth, html, text }] in outline order.
 * Returns { html, text, tabs: [{ id, title, depth, wordCount }] }. A document with a single
 * section is saved exactly as it was before sections, without a title.
 */
export function joinSections(parts) {
  const tabs = parts.map(({ id, title, depth, text }) => ({ id, title, depth: Math.min(depth, 2), wordCount: countWords(text) }));
  if (parts.length === 1) return { html: parts[0].html, text: parts[0].text, tabs };
  return {
    html: parts
      .map(({ id, title, depth, html }) => {
        const level = Math.min(depth, 2) + 1;
        return `<h${level} data-tab-id="${escapeHtml(id)}">${escapeHtml(title)}</h${level}>${html}`;
      })
      .join(''),
    text: parts.map(({ title, text }) => `${title}\n${text}`.trim()).join('\n\n'),
    tabs,
  };
}
