// PEER-64: the getting-started list at the top of Workspaces for a new student or lecturer. Each
// line is ticked from the person's own data (classes, modules, groups, hand-ins) or from what they
// did here (opened a document, saved a grade); a tick stays once it is seen. When every line is
// done a short celebration plays and "Hide this" puts it away for good.
import React, { useEffect, useMemo, useState } from 'react';
import { checklistFor, checklistProgress } from './onboarding';
import './onboarding.css';

const COLOURS = ['#1D9E75', '#f5b83d', '#3b82f6', '#e0607e', '#8b5cf6', '#2fb886'];

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
    left: `${(i * 37) % 100}%`,
    background: COLOURS[i % COLOURS.length],
    animationDelay: `${(i % 7) * 0.08}s`,
    transform: `rotate(${(i * 47) % 360}deg)`,
  })), []);
  return <div className="ob-confetti" aria-hidden="true">{bits.map((s, i) => <i key={i} style={s} />)}</div>;
}

const Tick = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12l5 5L20 7" />
  </svg>
);

export default function GettingStarted({ role, api, groups = [], submissions = [], marked = [], darkMode = false, onGo, onDone, onDismiss }) {
  const [data, setData] = useState({ classes: [], courses: [] });

  useEffect(() => {
    if (!api) return undefined;
    let active = true;
    Promise.all([api.listClasses(), api.listMyCourses()])
      .then(([classes, courses]) => active && setData({ classes: classes || [], courses: courses || [] }))
      .catch(() => {}); // the list just stays unticked; the screens below show their own errors
    return () => { active = false; };
  }, [api]);

  const items = checklistFor(role, { ...data, groups, submissions, marked });
  const progress = checklistProgress(items);
  const newlyDone = items.filter((i) => i.done && !marked.includes(i.id)).map((i) => i.id).join(',');
  useEffect(() => {
    if (newlyDone) onDone?.(newlyDone.split(','));
  }, [newlyDone]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="ob-root ob-check" data-theme={darkMode ? 'dark' : 'light'} aria-labelledby="ob-check-title">
      {progress.complete && <Confetti />}
      <div className="ob-check-head">
        <h2 id="ob-check-title">{progress.complete ? 'You’re all set' : 'Getting started'}</h2>
        <span className="ob-check-count">{progress.done} of {progress.total} done</span>
      </div>
      <div
        className="ob-bar"
        role="progressbar"
        aria-label="Getting started"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
      >
        <span style={{ width: `${progress.percent}%` }} />
      </div>
      {progress.complete ? (
        <div className="ob-done-msg">
          <span>Everything on the list is done. Nice work.</span>
          <button type="button" className="ob-btn is-main" onClick={onDismiss}>Hide this</button>
        </div>
      ) : (
        <>
          <ul className="ob-items">
            {items.map((item) => (
              <li key={item.id} className={`ob-item ${item.done ? 'is-done' : ''}`}>
                <span className="ob-tick">{item.done && <Tick />}</span>
                <span className="ob-item-text">
                  <span className="ob-item-label">{item.label}<span className="ob-count">{item.done ? ' (done)' : ' (to do)'}</span></span>
                  <span className="ob-item-hint">{item.hint}</span>
                </span>
                {!item.done && onGo && (
                  <button type="button" className="ob-link" onClick={() => onGo(item.tab)} aria-label={`Go: ${item.label}`}>Go</button>
                )}
              </li>
            ))}
          </ul>
          <p className="ob-small" style={{ textAlign: 'right' }}>
            <button type="button" className="ob-link" onClick={onDismiss}>Hide this list</button>
          </p>
        </>
      )}
    </section>
  );
}
