import React from 'react';
import { effectiveDeadline } from '../deadlines/effectiveDeadline';
import { formatDateTime } from '../utils/workspaceHelpers';

export default function StudentOverview({ groups = [], onOpen, darkMode }) {
  const now = Date.now();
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
        <h2>Workspace progress</h2>
        <div className="px-metrics">
          <div><strong>{groups.length}</strong><span>Workspaces</span></div>
          <div><strong>{handedIn}</strong><span>Handed in</span></div>
        </div>
      </div>
      <div style={card}>
        <h2>Upcoming deadlines</h2>
        {upcoming.length ? <ul className="px-deadlines">{upcoming.map((g) => (
          <li key={g.id}><button type="button" onClick={() => onOpen(g)}>
            <strong>{g.name}</strong><span style={{ color: muted }}>{formatDateTime(effectiveDeadline(g))}</span>
          </button></li>
        ))}</ul> : <p style={{ color: muted, margin: 0 }}>No upcoming workspace deadlines.</p>}
      </div>
    </section>
  );
}
