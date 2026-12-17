// Equations (PEER-49): the document keeps the LaTeX text; Temml turns it into MathML, which
// browsers draw themselves. Loaded only when a document has an equation or one is being written.
import { MAX_LATEX } from '../utils/citations.js';

let temml = null;
let loading = null;

export function loadMath() {
  loading ??= import('temml').then(
    (m) => { temml = m.default || m; },
    (err) => { loading = null; throw err; }
  );
  return loading;
}

export const hasMath = (html) => String(html || '').includes('href="#eq-');

/** The equation as MathML, or null when it can't be read or Temml isn't loaded yet. */
export function renderMath(latex, display = false) {
  const text = String(latex || '').slice(0, MAX_LATEX).trim();
  if (!temml || !text) return null;
  try {
    // trust: false refuses \href and other commands that could add links or styles.
    return temml.renderToString(text, { displayMode: display, throwOnError: true, trust: false, maxExpand: 100, maxSize: [10, 100] });
  } catch {
    return null;
  }
}
