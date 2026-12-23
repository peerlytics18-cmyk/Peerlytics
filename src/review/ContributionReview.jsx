// "Who wrote what" (PEER-40): the lecturer sees the whole submitted document once, can colour
// it by the student who actually wrote each piece, and click a paragraph for its history.
// The colours come from the server's records frozen at hand-in (src/collab/authorship.js);
// the HTML itself is the submitted copy, never changed. Owning a section is not writing it.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import { formatDateTime } from '../utils/workspaceHelpers';
import { highlightRecordedPastes } from './pasteHighlights';
import {
  BLOCK_SELECTOR,
  MAX_COLOURED,
  authorColour,
  authorName,
  blockDetails,
  sectionBreakdown,
  segmentsFor,
  summarize,
} from './contribution';
import './review.css';

/** Number the text blocks and, when `on`, wrap each run of text in its author's colour. */
function paint(root, authorship, { on, dark }) {
  const elements = [...root.querySelectorAll(BLOCK_SELECTOR)];
  let unmatched = Math.max(0, elements.length - authorship.blocks.length);
  elements.forEach((el, i) => {
    const block = authorship.blocks[i];
    if (!block) return;
    el.dataset.block = String(i);
    el.tabIndex = 0; // a paragraph can be chosen with the keyboard too
    // Painted once: effects can run twice (React strict mode), and the DOM is fresh per toggle.
    if (!on || block.title || el.dataset.painted) return;
    el.dataset.painted = "1";
    const walker = root.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    const segments = segmentsFor(nodes.map((n) => n.data.length), block);
    if (!segments) {
      unmatched += 1;
      return;
    }
    nodes.forEach((node, k) => {
      if (!segments[k].length) return;
      const frag = root.ownerDocument.createDocumentFragment();
      for (const { start, end, a } of segments[k]) {
        const span = root.ownerDocument.createElement('span');
        span.className = a >= 0 && a < MAX_COLOURED ? 'pl-auth' : 'pl-auth pl-auth-none';
        span.style.setProperty('--c', authorColour(a, dark));
        span.dataset.a = String(a);
        span.textContent = node.data.slice(start, end);
        frag.appendChild(span);
      }
      node.parentNode.replaceChild(frag, node);
    });
  });
  return unmatched;
}

const when = (ms) => (ms ? formatDateTime(new Date(ms).toISOString()) : null);
const chars = (n) => `${n.toLocaleString()} character${n === 1 ? '' : 's'}`;

function Swatch({ a, dark }) {
  return <span className={a >= 0 && a < MAX_COLOURED ? 'pl-sw' : 'pl-sw pl-sw-none'} style={{ '--c': authorColour(a, dark) }} aria-hidden="true" />;
}

export default function ContributionReview({ authorship, html, sections = [], pasteEvents = [], title, subtitle, darkMode = false, onClose }) {
  const [on, setOn] = useState(true);
  const [showPastes, setShowPastes] = useState(true);
  const [selected, setSelected] = useState(null); // { index, text }
  const [unmatched, setUnmatched] = useState(0);
  const page = useRef(null);
  const closeButton = useRef(null);
  const clean = useMemo(() => sanitizeHtml(html || ''), [html]);
  const summary = useMemo(() => summarize(authorship), [authorship]);
  const bySection = useMemo(() => sectionBreakdown(authorship, sections), [authorship, sections]);
  const details = selected ? blockDetails(authorship, selected.index, { blockText: selected.text, sections, pasteEvents }) : null;

  useLayoutEffect(() => {
    if (page.current) {
      setUnmatched(paint(page.current, authorship, { on, dark: darkMode }));
      if (showPastes) highlightRecordedPastes(page.current, pasteEvents);
    }
  }, [authorship, on, showPastes, darkMode, clean, pasteEvents]);

  useEffect(() => {
    if (!page.current) return;
    page.current.querySelectorAll('[data-block].pl-sel').forEach((el) => el.classList.remove('pl-sel'));
    if (selected) page.current.querySelector(`[data-block="${selected.index}"]`)?.classList.add('pl-sel');
  }, [selected, on, darkMode]);

  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pick = (e) => {
    const el = e.target.closest?.('[data-block]');
    if (!el) return;
    setSelected({ index: Number(el.dataset.block), text: el.textContent || '' });
  };

  return (
    <div className={`pl-review${darkMode ? ' pl-review-dark' : ''}`} role="dialog" aria-modal="true" aria-labelledby="pl-review-title">
      <header className="pl-review-top">
        <div className="pl-review-title">
          <h2 id="pl-review-title">Who wrote what · {title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <label className="pl-switch">
          <input type="checkbox" role="switch" checked={on} onChange={(e) => setOn(e.target.checked)} />
          <span>Highlight by student</span>
        </label>
        <label className="pl-switch"><input type="checkbox" checked={showPastes} onChange={(e) => setShowPastes(e.target.checked)} />
          <span>Show recorded pastes</span></label>
        <button ref={closeButton} type="button" className="pl-review-btn" onClick={onClose}>Close</button>
      </header>

      <div className="pl-review-body">
        <div className="pl-review-canvas">
          <article
            key={`${on}-${showPastes}-${darkMode}`}
            ref={page}
            className="pl-review-page"
            onClick={pick}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && pick(e)}
            aria-label="Submitted document. Select a paragraph to see who wrote it."
            dangerouslySetInnerHTML={{ __html: clean }}
          />
        </div>

        <aside className="pl-review-side" aria-label="Contributions">
          <section>
            <h3>Share of the submitted text</h3>
            <ul className="pl-legend">
              {summary.people.map((p) => (
                <li key={p.a}>
                  <Swatch a={p.a} dark={darkMode} />
                  <span className="pl-legend-name">{p.name}</span>
                  <span className="pl-legend-num">{p.share}%</span>
                </li>
              ))}
              {summary.nobody.map((p) => (
                <li key={p.a} className="pl-legend-muted">
                  <Swatch a={p.a} dark={darkMode} />
                  <span className="pl-legend-name">{p.name}</span>
                  <span className="pl-legend-num">{p.share}%</span>
                </li>
              ))}
            </ul>
            {authorship.truncated && <p className="pl-note">This document is very long: only its first part is coloured.</p>}
            {unmatched > 0 && on && <p className="pl-note">{unmatched} paragraph{unmatched === 1 ? '' : 's'} could not be matched to the records and {unmatched === 1 ? 'is' : 'are'} not coloured.</p>}
          </section>

          {details ? (
            <section className="pl-detail" aria-live="polite">
              <div className="pl-detail-head">
                <h3>{details.isTitle ? 'Section title' : 'This paragraph'}</h3>
                <button type="button" className="pl-link" onClick={() => setSelected(null)}>Clear</button>
              </div>
              {details.section && (
                <p>
                  Section <strong>{details.section.title}</strong>
                  {details.section.ownerName ? <>, owned by <strong>{details.section.ownerName}</strong></> : ', no owner'}
                  {details.ownerWrote === false && <span className="pl-flag"> · the owner wrote none of this paragraph</span>}
                </p>
              )}
              {details.isTitle ? (
                <p className="pl-muted">Titles are set on the section, not written in the text.</p>
              ) : (
                <>
                  <h4>Written by</h4>
                  <ul className="pl-legend">
                    {details.writers.map((w) => (
                      <li key={w.a} className={w.a < 0 ? 'pl-legend-muted' : ''}>
                        <Swatch a={w.a} dark={darkMode} />
                        <span className="pl-legend-name">{w.name}</span>
                        <span className="pl-legend-num">{w.share}%</span>
                      </li>
                    ))}
                    {!details.writers.length && <li className="pl-muted">Empty paragraph</li>}
                  </ul>
                  <dl className="pl-kv">
                    <dt>Started by</dt>
                    <dd>{details.origin ? details.origin.name : 'Not recorded'}</dd>
                    <dt>Also written by</dt>
                    <dd>{details.later.length ? details.later.map((l) => l.name).join(', ') : 'Nobody else'}</dd>
                    <dt>Written between</dt>
                    <dd>{details.from ? `${when(details.from)} and ${when(details.to)}` : 'Not recorded'}</dd>
                  </dl>
                  <h4>Pastes in this paragraph</h4>
                  {details.pastes.length ? (
                    <ul className="pl-plain">
                      {details.pastes.map((p, i) => (
                        <li key={i}>{p.userName || 'A member'} pasted about {p.words} words{p.at ? `, ${when(p.at)}` : ''}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="pl-muted">None recorded.</p>
                  )}
                  <p className="pl-muted">Pastes are what the writer&apos;s browser saw being pasted. Where the text came from is not known.</p>
                </>
              )}
            </section>
          ) : (
            <p className="pl-hint">Select a paragraph to see who wrote it, when, and any pastes in it.</p>
          )}

          <section className="pl-paste-list">
            <h3>Recorded pastes ({pasteEvents.length})</h3>
            {pasteEvents.length ? pasteEvents.map((p, i) => <div key={i}>
              <strong>{p.userName || 'Writer not recorded'}</strong> · {p.changeType === 'paste-large' ? 'Large paste' : 'Paste'}
              <p>{String(p.contentSnippet || '').slice(0, 180) || 'Excerpt unavailable'}{p.contentSnippet?.length > 180 ? '…' : ''}</p>
            </div>) : <p className="pl-muted">No paste events were recorded for this submission.</p>}
            <p className="pl-muted">Yellow marks show uniquely matched excerpts. Edited or repeated text may only appear in this list.</p>
          </section>

          <section>
            <h3>By section</h3>
            <table className="pl-table">
              <thead>
                <tr><th scope="col">Section</th><th scope="col">Owner</th><th scope="col">Written by</th></tr>
              </thead>
              <tbody>
                {bySection.map((row) => (
                  <tr key={row.section}>
                    <td>{row.title}</td>
                    <td>{row.ownerName || '—'}</td>
                    <td>{row.by.length ? row.by.map((b) => `${authorName(authorship, b.a)} ${b.share}%`).join(', ') : 'Empty'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <h3>Writing sessions</h3>
            <table className="pl-table">
              <thead>
                <tr><th scope="col">Student</th><th scope="col">In final text</th><th scope="col">Typed or inserted</th><th scope="col">Sessions</th><th scope="col">Large insertions</th></tr>
              </thead>
              <tbody>
                {summary.people.map((p) => (
                  <tr key={p.a}>
                    <td>{p.name}</td>
                    <td>{chars(p.chars)}</td>
                    <td>{chars(p.inserted)}</td>
                    <td>{p.sessions}</td>
                    <td>{p.bulk}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="pl-how">
            <h3>How this is worked out</h3>
            <p>
              The live editing server records which signed-in account sent each change. Every piece of text keeps the
              editor session that wrote it, so the colours show who actually wrote it, not who owns the section.
            </p>
            <p>
              &ldquo;Typed or inserted&rdquo; includes text later deleted or rewritten. A large insertion is 200 or more
              characters added at once: a paste, a drop or an undo. Text written before this tracking started, the
              one-time copy of older text, and changes sent with another account&apos;s session are credited to nobody.
            </p>
            <p>
              These numbers are evidence to read, not a grade. They don&apos;t show research, planning or discussion that
              left no text.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
