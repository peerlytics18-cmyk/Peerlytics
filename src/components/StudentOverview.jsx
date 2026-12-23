import React, { useEffect, useState } from 'react';
import { effectiveDeadline } from '../deadlines/effectiveDeadline';
import { formatDateTime } from '../utils/workspaceHelpers';

function deadlineLabel(value, now) {
  const hours = Math.ceil((Date.parse(value) - now) / 3600000);
  return hours <= 24 ? `Due in ${hours}h` : `Due in ${Math.ceil(hours / 24)} days`;
}

export default function StudentOverview({ groups = [], onOpen, darkMode, recent = [] }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const upcoming = groups
    .filter((g) => !g.submission?.status && Number.isFinite(Date.parse(effectiveDeadline(g))) && Date.parse(effectiveDeadline(g)) >= now)
    .sort((a, b) => Date.parse(effectiveDeadline(a)) - Date.parse(effectiveDeadline(b)))
    .slice(0, 3);
  const handedIn = groups.filter((g) => g.submission?.status === 'done').length;
  const card = { border: `1px solid ${darkMode ? '#35443d' : '#d8e5de'}`, background: darkMode ? '#1c2721' : '#f4f9f6', borderRadius: 14, padding: 16 };
  const muted = darkMode ? '#a9b8af' : '#52665b';
  return (
    <section aria-label="Student overview" className="px-overview">
      <div style={card}>
        <h2>Your next step</h2>
        {upcoming[0] ? <button type="button" className="px-next-action" onClick={() => onOpen(upcoming[0])}>
          Open {upcoming[0].name} <span>{deadlineLabel(effectiveDeadline(upcoming[0]), now)}</span>
        </button> : <p style={{ color: muted, margin: '0 0 10px' }}>Open a workspace to continue writing.</p>}
        <div className="px-metrics">
          <div><strong>{groups.length}</strong><span>Workspaces</span></div>
          <div><strong>{handedIn}</strong><span>Handed in</span></div>
        </div>
      </div>
      <div style={card}>
        <h2>Upcoming deadlines</h2>
        {upcoming.length ? <ul className="px-deadlines">{upcoming.map((g) => (
          <li key={g.id}><button type="button" onClick={() => onOpen(g)}>
            <strong>{g.name}</strong><span style={{ color: muted }}>{formatDateTime(effectiveDeadline(g))} · {deadlineLabel(effectiveDeadline(g), now)}</span>
          </button></li>
        ))}</ul> : <p style={{ color: muted, margin: 0 }}>No upcoming workspace deadlines.</p>}
      </div>
      {recent.length > 0 && <div style={card} className="px-recent">
        <h2>Recently opened</h2>
        <ul className="px-deadlines">{recent.map((g) => <li key={g.id}>
          <button type="button" onClick={() => onOpen(g)}><strong>{g.name}</strong><span style={{ color: muted }}>Resume workspace</span></button>
        </li>)}</ul>
      </div>}
    </section>
  );
}
