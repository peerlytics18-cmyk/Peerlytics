// Merge & Preview (PEER-33): the whole document as one read-only page, the way it will be
// handed in, with a contents list, who owns each section, how far along it is, and what still
// needs doing. The page is the same merged text that is saved and submitted
// (src/collab/sectionsExport.js), shown only through the sanitiser.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import { buildPrintHtml, printPage } from '../utils/printDocument';
import { finishHtml, followInside } from './finish';
import { hasMath, loadMath } from './math';
import { HeaderFooter, pageVars } from './PageFrame';
import { normalizePageSetup } from '../utils/pageSetup';
import { previewSummary } from './previewSummary';
import { goalProgress } from '../utils/wordGoal';

/**
 * html: the merged document, or null while sections load. sections: useSections' list (may be
 * empty). tabs: the export's per-section word counts. words: the total for a single body.
 */
export default function MergePreview({ title, subtitle, html, sections = [], tabs = [], words = 0, uid, onBack, onWord, wordBusy = false, canExport = false, pageSetup = null, refs = null, wordGoal = null, onError }) {
  const pageRef = useRef(null);
  const setup = useMemo(() => normalizePageSetup(pageSetup), [pageSetup]);
  const [printing, setPrinting] = useState(false);
  const clean = useMemo(() => (html == null ? null : sanitizeHtml(html)), [html]);
  const needsMath = hasMath(clean);
  const [mathReady, setMathReady] = useState(false);
  useEffect(() => {
    if (needsMath) loadMath().then(() => setMathReady(true), () => {}); // without it, the LaTeX text shows
  }, [needsMath]);
  const parts = useMemo(
    () => (clean == null ? null : finishHtml(clean, { setup, title, refs })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mathReady: draw the equations once they can be
    [clean, setup, title, refs, mathReady]
  );
  // Contents, citations and notes go to their place without changing the app's address.
  const onLinkClick = (e) => followInside(e, pageRef.current);
  const summary = useMemo(
    () => previewSummary(sections.length > 1 ? sections : [], tabs, { uid, words: sections.length > 1 ? null : words }),
    [sections, tabs, uid, words]
  );

  const goal = goalProgress(summary.words, wordGoal);
  const goTo = (id) => {
    const el = pageRef.current?.querySelector(`[data-tab-id="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const print = async () => {
    if (clean == null) return;
    setPrinting(true);
    try {
      await printPage(buildPrintHtml({ title, subtitle, html: clean, pageSetup: setup, refs }));
    } catch {
      onError?.('The print window could not open. Try again.');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="pe-preview" aria-label="Merge and preview">
      <div className="pe-preview-bar">
        <button type="button" className="pe-text-btn" onClick={onBack}>
          ← Back to writing
        </button>
        <span className="pe-preview-count">
          {summary.count > 1 ? `${summary.count} sections · ` : ''}
          {goal ? `${goal.label} (${goal.hint})` : `${summary.words.toLocaleString()} words`}
        </span>
        {canExport && (
          <span className="pe-preview-actions">
            <button type="button" className="pe-head-btn" onClick={onWord} disabled={wordBusy || clean == null}>
              {wordBusy ? 'Preparing…' : 'Download Word'}
            </button>
            <button type="button" className="pe-head-btn is-active" onClick={print} disabled={printing || clean == null}>
              {printing ? 'Opening…' : 'Print / Save as PDF'}
            </button>
          </span>
        )}
      </div>

      <div className="pe-preview-body">
        {summary.rows.length > 1 && (
          <aside className="pe-preview-side" aria-label="Contents">
            <h2>Contents</h2>
            <ol className="pe-preview-toc">
              {summary.rows.map((r) => (
                <li key={r.id} style={{ '--depth': r.depth }}>
                  <button type="button" onClick={() => goTo(r.id)}>
                    <span className={`pe-dot pe-status-${r.status}`} aria-hidden="true" />
                    <span className="pe-toc-title">
                      {r.number}. {r.title}
                    </span>
                    <span className="pe-toc-meta">
                      {r.owner} · {r.statusLabel} · {r.words} words
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            {summary.warnings.length > 0 && (
              <div className="pe-preview-warn" role="status">
                <h3>Before you submit</h3>
                <ul>
                  {summary.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        )}
        <div className="pe-preview-scroll">
          {clean == null ? (
            <p className="pe-preview-wait" role="status">
              Loading every section…
            </p>
          ) : (
            // The editor's own page classes, so the preview looks exactly like the document.
            <article className={`workspace-editor-gdoc-page pe-preview-page${setup.style === 'apa' ? ' pe-apa' : ''}`} style={pageVars(setup)}>
              <HeaderFooter setup={setup} where="header" />
              <div className="ProseMirror pe-doc">
                {/* cover and contents: text only (editor/finish.js) */}
                {parts.front && <div onClick={onLinkClick} dangerouslySetInnerHTML={{ __html: parts.front }} />}
                {!setup.cover.on && <h1 className="pe-preview-title">{title}</h1>}
                {/* sanitised above (utils/sanitizeHtml.js) */}
                <div ref={pageRef} onClick={onLinkClick} dangerouslySetInnerHTML={{ __html: parts.html }} />
              </div>
              <HeaderFooter setup={setup} where="footer" />
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
