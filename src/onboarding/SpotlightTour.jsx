// PEER-64: the spotlight tour. The screen dims except the real control the step is about, a ring
// pulses around it and a card explains it. "Try it" steps also move on when the person clicks
// the control itself; the rest of the screen can't be clicked meanwhile. Escape skips the tour,
// the arrow keys move between steps. A step whose control is not on screen (a phone, where the
// menu is folded away) shows its card in the middle.
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { placeCard, spotlightFor } from './onboarding';
import './onboarding.css';

const PAD = 6;

function findTarget(name) {
  const el = typeof document === 'undefined' ? null : document.querySelector(`[data-tour="${name}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const visible = r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
  return visible ? { el, rect: r } : null;
}

export default function SpotlightTour({ role, darkMode = false, onDone }) {
  const steps = spotlightFor(role);
  const [at, setAt] = useState(0);
  const [hole, setHole] = useState(null); // the highlighted box, padded, or null
  const [cardSize, setCardSize] = useState({ width: 320, height: 210 });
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
    const found = findTarget(step.target);
    found?.el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    const measure = () => {
      const t = findTarget(step.target);
      setView({ width: window.innerWidth, height: window.innerHeight });
      setHole((old) => {
        if (!t) return null;
        const r = t.rect;
        const box = { left: r.left - PAD, top: r.top - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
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
      if (!e.target?.closest?.(`[data-tour="${step.target}"]`)) return;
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
        <h2 id={titleId}>{step.title}</h2>
        <p>{step.body}</p>
        {step.tryIt && rect && <div className="ob-try">Try it: {step.tryIt}</div>}
        <p className="ob-count" aria-live="polite">Step {at + 1} of {steps.length}</p>
        <div className="ob-foot">
          <div className="ob-dots" aria-hidden="true">
            {steps.map((s, i) => <span key={s.target + i} className={`ob-dot ${i === at ? 'is-now' : i < at ? 'is-done' : ''}`} />)}
          </div>
          <div className="ob-buttons">
            {at > 0 ? <button type="button" className="ob-btn" onClick={back}>Back</button>
              : <button type="button" className="ob-btn" onClick={() => done.current()}>Skip the tour</button>}
            <button type="button" className="ob-btn is-main" ref={nextBtn} onClick={next}>{last ? 'Finish' : 'Next'}</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
