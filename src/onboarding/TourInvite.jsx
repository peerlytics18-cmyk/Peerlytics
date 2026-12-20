// PEER-71: a small card in the corner that offers a tour (the lecturer's marking tour the first
// time they open Submitted Work). "Not now" puts it away for good; the ? menu still has the tour.
import React from 'react';
import DemoClip from './DemoClip';
import './onboarding.css';

export default function TourInvite({ label, clip, title, body, startLabel = 'Start the tour', darkMode = false, onStart, onLater }) {
  return (
    <aside className="ob-root ob-invite" data-theme={darkMode ? 'dark' : 'light'} aria-label={label}>
      {clip && <DemoClip name={clip} />}
      <h2>{title}</h2>
      <p>{body}</p>
      <div className="ob-foot">
        <button type="button" className="ob-link" onClick={onLater}>Not now</button>
        <button type="button" className="ob-btn is-main" onClick={onStart}>{startLabel}</button>
      </div>
      <p className="ob-small">You can start it any time from the <b>?</b> at the top of the screen.</p>
    </aside>
  );
}
