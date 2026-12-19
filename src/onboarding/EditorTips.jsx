// PEER-64: three short tips the first time a new student or lecturer opens a document. "Got it"
// on the last one, or "Hide tips", keeps them away (users/{uid}.onboarding.editorTipsSeen).
import React, { useState } from 'react';
import { EDITOR_TIPS } from './onboarding';
import './onboarding.css';

export default function EditorTips({ darkMode = false, onDone }) {
  const [at, setAt] = useState(0);
  const tip = EDITOR_TIPS[at];
  const last = at === EDITOR_TIPS.length - 1;
  return (
    <aside className="ob-root ob-tip" data-theme={darkMode ? 'dark' : 'light'} aria-label="Editor tips" aria-live="polite">
      <h2>{tip.title}</h2>
      <p>{tip.body}</p>
      <div className="ob-foot">
        <span className="ob-check-count">Tip {at + 1} of {EDITOR_TIPS.length}</span>
        <div className="ob-buttons">
          {!last && <button type="button" className="ob-link" onClick={onDone}>Hide tips</button>}
          <button type="button" className="ob-btn is-main" onClick={() => (last ? onDone() : setAt(at + 1))}>{last ? 'Got it' : 'Next tip'}</button>
        </div>
      </div>
    </aside>
  );
}
