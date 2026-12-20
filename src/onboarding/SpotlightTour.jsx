// PEER-64: the spotlight tour. The screen dims except the real control the step is about, a ring
// pulses around it and a card explains it. "Try it" steps also move on when the person clicks
// the control itself; the rest of the screen can't be clicked meanwhile. Escape or × ends the
// tour, the arrow keys move between steps. A step whose control is not on screen (a phone, where
// the menu is folded away) shows its card in the middle.
// PEER-69: each card has a small animation (DemoClip), a progress bar with the step's chapter,
// and the same component runs the editor walkthrough (`steps` = EDITOR_TOUR, `label`). Optional
// steps whose control is not on the screen when the tour starts are left out (pickSteps).
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { pickSteps, placeCard, spotlightFor } from './onboarding';
import DemoClip from './DemoClip';
import './onboarding.css';

const PAD = 6;

// A step's target is a data-tour name, or "css:<selector>" for a screen's own heading or field
// (PEER-71). The first match is used.
export const selectorOf = (name) => (String(name).startsWith('css:') ? String(name).slice(4) : `[data-tour="${name}"]`);
const find = (name) => {
  if (!name || typeof document === 'undefined') return null;
  try { return document.querySelector(selectorOf(name)); } catch { return null; }
};

function findTarget(name) {
  const el = find(name);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const visible = r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
  return visible ? { el, rect: r } : null;
}

// On the page at all (it may need scrolling into view), for pickSteps.
const onPage = (name) => {
  const el = find(name);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/** lastAction: { label, run } shows one more button on the last card (PEER-70: the practice page). */
export default function SpotlightTour({ role, steps: given, label = 'Welcome tour', darkMode = false, onDone, lastAction = null }) {
  const [steps] = useState(() => pickSteps(given || spotlightFor(role), onPage));
  const [at, setAt] = useState(0);
  const [hole, setHole] = useState(null); // the highlighted box, padded, or null
  const [cardSize, setCardSize] = useState({ width: 340, height: 330 });
  const [view, setView] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const card = useRef(null);
  const nextBtn = useRef(null);
  const titleId = useId();
  const done = useRef(onDone);
  done.current = onDone;
  const step = steps[at];
  const last = at === steps.length - 1;

  const atRef = useRef(0);
  atRef.current = at;
  const next = useCallback(() => {
    if (atRef.current >= steps.length - 1) done.current();
    else setAt(atRef.current + 1);
  }, [steps.length]);
  const back = useCallback(() => setAt(Math.max(0, atRef.current - 1)), []);

  // Follow the control: it can move when the window changes or a screen opens.
  useEffect(() => {
    if (!step) return undefined;
    const found = findTarget(step.target) || (find(step.target) ? { el: find(step.target) } : null);
    found?.el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    const measure = () => {
      const t = findTarget(step.target);
      setView({ width: window.innerWidth, height: window.innerHeight });
      setHole((old) => {
        if (!t) return null;
        const r = t.rect;
        // A very large control (the page) is cut to the window, so the card still fits beside it.
        const top = Math.max(r.top - PAD, 4);
        const bottom = Math.min(r.bottom + PAD, window.innerHeight - 4);
        const box = { left: r.left - PAD, top, width: r.width + PAD * 2, height: Math.max(0, bottom - top) };
        return old && ['left', 'top', 'width', 'height'].every((k) => Math.abs(old[k] - box[k]) < 0.5) ? old : box;
      });
    };
    measure();
    const timer = window.setInterval(measure, 300);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step]);

  // A "try it" step moves on when the real control is clicked. One listener on the page, so a
  // control drawn again (the screen it opens can re-render the menu) still counts, and the move
  // happens only if the tour is still on that step.
  useEffect(() => {
    if (!step?.tryIt) return undefined;
    const from = at;
    const onClick = (e) => {
      if (!e.target?.closest?.(selectorOf(step.target))) return;
      window.setTimeout(() => { if (atRef.current === from) next(); }, 300);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [step, at, next]);

  useLayoutEffect(() => {
    const r = card.current?.getBoundingClientRect();
    if (r && (Math.abs(r.width - cardSize.width) > 1 || Math.abs(r.height - cardSize.height) > 1)) setCardSize({ width: r.width, height: r.height });
  }, [at, hole, cardSize.width, cardSize.height]);

  useEffect(() => { nextBtn.current?.focus({ preventScroll: true }); }, [at]);

  useEffect(() => {
    const before = document.activeElement;
    // The arrows work while the card (or nothing) has the focus, never while typing elsewhere.
    const ours = () => card.current?.contains(document.activeElement) || document.activeElement === document.body;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        done.current();
      } else if (ours() && e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (ours() && e.key === 'ArrowLeft') {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, [next, back]);

  if (!step) return null;
  const rect = hole && { ...hole, right: hole.left + hole.width, bottom: hole.top + hole.height };
  const spot = placeCard(rect, cardSize, view);
  const blockers = rect
    ? [
        { left: 0, top: 0, width: view.width, height: Math.max(0, rect.top) },
        { left: 0, top: rect.bottom, width: view.width, height: Math.max(0, view.height - rect.bottom) },
        { left: 0, top: rect.top, width: Math.max(0, rect.left), height: rect.height },
        { left: rect.right, top: rect.top, width: Math.max(0, view.width - rect.right), height: rect.height },
      ]
    : [{ left: 0, top: 0, width: view.width, height: view.height }];
  const many = steps.length > 8;
  const percent = Math.round(((at + 1) / steps.length) * 100);

  return createPortal(
    <div className="ob-root" data-theme={darkMode ? 'dark' : 'light'}>
      {blockers.map((b, i) => <div key={i} className="ob-block" style={b} aria-hidden="true" />)}
      {/* Only a "try it" control can be clicked; the others are shown, not used. */}
      {rect && !step.tryIt && <div className="ob-block" style={{ ...hole, background: 'transparent' }} aria-hidden="true" />}
      {rect && <div className="ob-ring" style={hole} aria-hidden="true" />}
      <div
        ref={card}
        className="ob-card"
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        data-side={spot.side}
        style={{ left: spot.left, top: spot.top }}
      >
        <div className="ob-card-top">
          <span className="ob-chapter">{step.chapter ? `${label} · ${step.chapter}` : label}</span>
          <button type="button" className="ob-close" aria-label={`Close the ${label.toLowerCase()}`} onClick={() => done.current()}>×</button>
        </div>
        <div className="ob-step" key={at}>
          {step.clip && <DemoClip name={step.clip} />}
          <h2 id={titleId}>{step.title}</h2>
          <p>{step.body}</p>
          {step.tryIt && rect && <div className="ob-try">Try it: {step.tryIt}</div>}
        </div>
        <p className="ob-count" aria-live="polite">Step {at + 1} of {steps.length}</p>
        {many && (
          <div className="ob-progress" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
        )}
        <div className="ob-foot">
          {many ? (
            <span className="ob-steps-text" aria-hidden="true">{at + 1} / {steps.length}</span>
          ) : (
            <div className="ob-dots" aria-hidden="true">
              {steps.map((s, i) => <span key={(s.target || s.title) + i} className={`ob-dot ${i === at ? 'is-now' : i < at ? 'is-done' : ''}`} />)}
            </div>
          )}
          <div className="ob-buttons">
            {at > 0 ? <button type="button" className="ob-btn" onClick={back}>Back</button>
              : <button type="button" className="ob-btn" onClick={() => done.current()}>Skip the tour</button>}
            {last && lastAction && (
              <button type="button" className="ob-btn" onClick={() => { done.current(); lastAction.run(); }}>{lastAction.label}</button>
            )}
            <button type="button" className="ob-btn is-main" ref={nextBtn} onClick={next}>{last ? 'Finish' : 'Next'}</button>
          </div>
        </div>
        <p className="ob-keys" aria-hidden="true">← → to move · Esc to close</p>
      </div>
    </div>,
    document.body,
  );
}
