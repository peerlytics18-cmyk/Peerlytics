// Print a document, or save it as PDF from the print dialog (PEER-33). The page is built on
// its own in a hidden frame, so none of the app's screens, menus or colours are printed and a
// long document runs over as many pages as it needs. The browser makes the PDF, with real,
// selectable text. `html` must already be sanitised (utils/sanitizeHtml.js).

import { finishHtml } from '../editor/finish.js';
import { normalizePageSetup, pageCss } from './pageSetup.js';

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const PRINT_CSS = `
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font: 11pt/1.5 Arial, "Helvetica Neue", sans-serif; color: #1a1a1a; }
header.doc-head { border-bottom: 1px solid #ccc; margin-bottom: 18px; padding-bottom: 8px; }
header.doc-head h1 { margin: 0; font-size: 20pt; }
header.doc-head p { margin: 4px 0 0; color: #555; font-size: 10pt; }
h1, h2, h3 { line-height: 1.25; break-after: avoid; page-break-after: avoid; }
h1 { font-size: 20pt; margin: 22px 0 8px; } h2 { font-size: 16pt; margin: 18px 0 6px; } h3 { font-size: 13pt; margin: 14px 0 6px; }
[data-page-break="true"] { break-before: page; page-break-before: always; }
p { margin: 0 0 0.75em; orphans: 3; widows: 3; }
img { max-width: 100%; height: auto; break-inside: avoid; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 8px 0 12px; break-inside: auto; }
td, th { border: 1px solid #999; padding: 4px 6px; vertical-align: top; }
th { background: #f0f0f0; text-align: left; }
td > p, th > p { margin: 0; min-height: 1.5em; }
tr { break-inside: avoid; }
blockquote { margin: 8px 0 8px 12px; padding-left: 12px; border-left: 3px solid #bbb; color: #333; }
pre, code { font-family: Consolas, "Courier New", monospace; font-size: 10pt; }
pre { white-space: pre-wrap; background: #f6f6f6; padding: 8px; }
ul[data-type="taskList"] { list-style: none; padding-left: 4px; }
li[data-checked="true"] > p:first-child::before { content: "☑ "; }
li[data-checked="false"] > p:first-child::before { content: "☐ "; }
img[data-width="25"] { width: 25%; } img[data-width="50"] { width: 50%; } img[data-width="75"] { width: 75%; }
img { display: block; margin: 8px auto; } img[data-align="left"] { margin-left: 0; } img[data-align="right"] { margin-right: 0; }
img[data-caption] { break-after: avoid; } .doc-caption { font-size: 0.9em; color: #444; }
.doc-cover { display: flex; flex-direction: column; justify-content: center; min-height: 75vh; text-align: center; break-after: page; page-break-after: always; }
.doc-cover h1 { font-size: 26pt; margin: 0 0 24px; } .doc-cover p { margin: 0 0 10px; white-space: pre-line; }
.doc-toc { break-after: page; page-break-after: always; } .doc-toc p { margin: 0 0 6px; } .doc-toc a { color: inherit; text-decoration: none; }
.doc-toc-2 { padding-left: 18px; } .doc-toc-3 { padding-left: 36px; }
body.apa { font: 12pt/2 "Times New Roman", serif; } .apa p { margin: 0; } .apa main > p:not(.doc-caption) { text-indent: 1.27cm; }
.apa h1, .apa h2, .apa h3, .apa .doc-cover h1 { font-size: 12pt; line-height: 2; margin: 0; } .apa main > h1 { text-align: center; } .apa main > h3 { font-style: italic; }
.apa .doc-toc h2 { text-align: center; } .apa .doc-cover h1 { margin-bottom: 2em; }
main a { color: inherit; text-decoration: none; } .doc-ref { margin: 0 0 0.6em; padding-left: 1.27cm; text-indent: -1.27cm; overflow-wrap: anywhere; } .doc-note-text { font-size: 0.9em; }
math { font-family: "Cambria Math", "STIX Two Math", math; } .doc-eq-block { text-align: center; }
.apa main > p.doc-ref { text-indent: -1.27cm; } .apa main > p:is(.doc-eq-block, .doc-note-text) { text-indent: 0; }
mark { background: #fff3a3; }
.pe-flag { background: none; }
`;

/** The full page to print: a title block, then the document, on the paper of its page setup. */
export function buildPrintHtml({ title, subtitle = '', html, pageSetup = null, refs = null, dom }) {
  const setup = normalizePageSetup(pageSetup);
  const parts = finishHtml(html, { setup, title, refs, dom });
  const head = setup.cover.on
    ? ''
    : `<header class="doc-head"><h1>${escapeHtml(title || 'Document')}</h1>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</header>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title || 'Document')}</title><style>${pageCss(pageSetup)}${PRINT_CSS}</style></head><body class="${setup.style === 'apa' ? 'apa' : ''}">${parts.front}${head}<main>${parts.html}</main></body></html>`;
}

/** Open the print dialog for the page. Resolves when the dialog was opened. */
export function printPage(pageHtml, { doc = document } = {}) {
  return new Promise((resolve, reject) => {
    const frame = doc.createElement('iframe');
    frame.setAttribute('title', 'Print preview');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
    const cleanUp = () => setTimeout(() => frame.remove(), 1000);
    frame.onload = async () => {
      try {
        const win = frame.contentWindow;
        // Pictures must be loaded before the browser lays out the pages.
        await Promise.all([...win.document.images].map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
        win.addEventListener('afterprint', cleanUp, { once: true });
        win.focus();
        win.print();
        resolve();
      } catch (err) {
        frame.remove();
        reject(err);
      }
    };
    frame.srcdoc = pageHtml;
    doc.body.appendChild(frame);
  });
}
