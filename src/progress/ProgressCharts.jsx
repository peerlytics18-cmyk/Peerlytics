import React, { useState } from 'react';
import './progress-charts.css';

const COLORS = ['#16866a', '#e3ad49', '#83b9ad'];

export function ProgressRing({ title, description, segments, center, caption }) {
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  let position = 0;
  const stops = segments.map((item, i) => {
    const start = position;
    position += total ? item.value / total * 100 : 0;
    return `${COLORS[i % COLORS.length]} ${start}% ${position}%`;
  });
  return (
    <section className="pg-card">
      <h2>{title}</h2>
      <p className="pg-muted">{description}</p>
      <div className="pg-ring-layout">
        <div className="pg-ring" aria-hidden="true" style={{ background: total ? `conic-gradient(${stops.join(', ')})` : 'var(--pg-track)' }}>
          <div><strong>{center}</strong><span>{caption}</span></div>
        </div>
        <ul className="pg-legend">
          {segments.map((item, i) => <li key={item.label}>
            <span className="pg-dot" style={{ background: COLORS[i % COLORS.length] }} />
            <span>{item.label}</span><strong>{item.value.toLocaleString()}</strong>
          </li>)}
        </ul>
      </div>
    </section>
  );
}

export function ProgressBars({ title, description, items, format = (n) => n.toLocaleString(), maxValue }) {
  const [all, setAll] = useState(false);
  const max = maxValue || Math.max(1, ...items.map((item) => item.value));
  return (
    <section className="pg-card">
      <h2>{title}</h2>
      <p className="pg-muted">{description}</p>
      {items.length ? <ul className="pg-bars">
        {(all ? items : items.slice(0, 6)).map((item) => <li key={item.id}>
          <div><span>{item.label}</span><strong>{format(item.value)}</strong></div>
          <div className="pg-track" aria-hidden="true"><span style={{ width: `${item.value / max * 100}%` }} /></div>
        </li>)}
      </ul> : <p className="pg-muted">No data yet.</p>}
      {items.length > 6 && <button type="button" className="pg-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all'}</button>}
    </section>
  );
}

export function ProgressLayout({ darkMode, children }) {
  return <div className="pg-charts" data-theme={darkMode ? 'dark' : 'light'}>{children}</div>;
}
