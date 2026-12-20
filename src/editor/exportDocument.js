// PEER-68: the document's downloads in one place. Word is made in the browser (utils/docxExport,
// loaded only when asked for); PDF and printing go through the browser's print window
// (utils/printDocument), which makes a real PDF with selectable text when "Save as PDF" is chosen.
import { sanitizeHtml } from '../utils/sanitizeHtml.js';
import { buildPrintHtml, printPage } from '../utils/printDocument.js';
import { hasMath, loadMath } from './math.js';

/** Whether the "how to save as PDF" card was already seen in this browser. */
export const PDF_HELP_KEY = 'peerlytics.pdfHelpSeen';

export function pdfHelpSeen(storage = globalThis.localStorage) {
  try { return storage?.getItem(PDF_HELP_KEY) === '1'; } catch { return false; }
}

export function rememberPdfHelp(storage = globalThis.localStorage) {
  try { storage?.setItem(PDF_HELP_KEY, '1'); } catch { /* private mode */ }
}

/**
 * Open the print window for the whole document. The page's title is the document's name, so
 * "Save as PDF" suggests that name for the file. `html` may be unsanitised: it is cleaned here.
 */
export async function printWholeDocument({ title, subtitle = '', html, pageSetup = null, refs = null }) {
  const clean = sanitizeHtml(html || '');
  if (hasMath(clean)) await loadMath().catch(() => {}); // without it, the LaTeX text prints
  await printPage(buildPrintHtml({ title, subtitle, html: clean, pageSetup, refs }));
}

/** The download choices, in menu order. */
export const DOWNLOADS = Object.freeze([
  { id: 'word', label: 'Word document (.docx)', hint: 'Edit it in Word, Google Docs or LibreOffice', icon: 'W' },
  { id: 'pdf', label: 'PDF document (.pdf)', hint: 'Ready to hand in, share or upload', icon: 'PDF' },
  { id: 'print', label: 'Print', hint: 'Send it to a printer', icon: 'print' },
]);
