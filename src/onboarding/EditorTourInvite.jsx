// PEER-69: the first time someone opens a document, a small card offers the editor walkthrough
// (EDITOR_TOUR). "Start the tour" runs it, "Practise first" opens the practice page (PEER-70);
// "Not now" puts it away for good
// (users/{uid}.onboarding.editorTipsSeen). Either way the Editor tour button at the top of the
// document starts it again.
import React from 'react';
import DemoClip from './DemoClip';
import './onboarding.css';

export default function EditorTourInvite({ darkMode = false, onStart, onLater, onPractice }) {
  return (
    <aside className="ob-root ob-invite" data-theme={darkMode ? 'dark' : 'light'} aria-label="Editor tour">
      <DemoClip name="slash" />
      <h2>New to the editor?</h2>
      <p>
        A quick tour of every tool: headings, sections, citations, comments, versions, downloading and
        handing in. Short steps, about two minutes.
      </p>
      <div className="ob-foot">
        <button type="button" className="ob-link" onClick={onLater}>Not now</button>
        <span className="ob-buttons">
          {onPractice && <button type="button" className="ob-btn" onClick={onPractice}>Practise first</button>}
          <button type="button" className="ob-btn is-main" onClick={onStart}>Start the tour</button>
        </span>
      </div>
      <p className="ob-small">You can start it any time with <b>Editor tour</b> at the top of the document.</p>
    </aside>
  );
}
