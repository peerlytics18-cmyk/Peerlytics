// PEER-64: the animated welcome a new student or lecturer sees first. "Show me around" starts the
// spotlight tour; "Skip for now" (or Escape) ends the demo, which counts as seen.
import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { WELCOME, spotlightFor } from './onboarding';
import DemoClip from './DemoClip';
import './onboarding.css';

export default function WelcomeIntro({ role, name, darkMode = false, onStart, onSkip }) {
  const text = WELCOME[role];
  const titleId = useId();
  const main = useRef(null);
  const skip = useRef(onSkip);
  skip.current = onSkip;

  useEffect(() => {
    const before = document.activeElement;
    main.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        skip.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, []);

  if (!text) return null;
  const first = String(name || '').trim().split(/\s+/)[0];
  return createPortal(
    <div className="ob-root ob-welcome" data-theme={darkMode ? 'dark' : 'light'}>
      <div className="ob-welcome-card" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="ob-mark" aria-hidden="true">
          <span className="ob-mark-ring" />
          <span className="ob-mark-ring is-late" />
          <span className="ob-mark-core">P</span>
        </div>
        <h2 id={titleId}>Welcome to Peerlytics</h2>
        <p className="ob-lead">{first ? `Hi ${first}. ` : ''}{text.lead}</p>
        {/* PEER-69: a moving picture of what the app is for */}
        <DemoClip name={role === 'lecturer' ? 'classes' : 'type'} />
        <ol className="ob-points">
          {text.points.map((p, i) => (
            <li key={p}><span className="ob-num" aria-hidden="true">{i + 1}</span>{p}</li>
          ))}
        </ol>
        <div className="ob-actions">
          <button type="button" className="ob-btn" onClick={onSkip}>Skip for now</button>
          <button type="button" className="ob-btn is-main" ref={main} onClick={onStart}>Show me around</button>
        </div>
        <p className="ob-small">{spotlightFor(role).length} short steps, about a minute. Settings → Appearance can show it again.</p>
      </div>
    </div>,
    document.body,
  );
}
