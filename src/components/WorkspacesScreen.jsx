// The workspace page (the Workspaces tab), moved out of peerlytics-app.jsx in PEER-43. It lists
// your own workspaces first, then each assignment's groups (utils/workspaceSections.js), and makes
// new ones through onCreate. A lecturer's teaching summary comes in as lecturerHome.
import React, { useState } from 'react';
import DeadlineInput from '../courses/DeadlineInput';
import { effectiveDeadline, isExtended } from '../deadlines/effectiveDeadline';
import { FREE_PEOPLE } from '../utils/billing';
import { canDeleteWorkspace } from '../utils/ownership';
import { formatDate } from '../utils/workspaceHelpers';
import { workspaceSections } from '../utils/workspaceSections';
import StudentOverview from './StudentOverview';
import './workspace-overview.css';

// Deterministic, distinct gradient per workspace so each card reads differently
// instead of every tile showing the same "WS".
const WS_GRADIENTS = [
  ['#1D9E75', '#4facfe'], ['#6a5acd', '#4facfe'], ['#e67e22', '#f1c40f'],
  ['#e74c3c', '#e67e22'], ['#16a085', '#1abc9c'], ['#8e44ad', '#e84393'],
  ['#2980b9', '#6dd5fa'], ['#11998e', '#38ef7d'],
];
const wsGradient = (key) => {
  const s = String(key || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return WS_GRADIENTS[h % WS_GRADIENTS.length];
};
const wsInitials = (name) =>
  String(name || 'W').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || 'W';

/** Rounded workspace icon: per-name gradient tile with a folder glyph + initials. */
const WorkspaceIcon = ({ name, id, size = 44 }) => {
  const [a, b] = wsGradient(id || name);
  return (
    <div style={{
      width: size, height: size, borderRadius: size * 0.27,
      background: `linear-gradient(135deg, ${a}, ${b})`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: '#fff', fontWeight: 800, fontSize: size * 0.34, letterSpacing: 0.5,
      boxShadow: `0 4px 12px ${a}40`, position: 'relative', flexShrink: 0,
    }}>
      <svg width={size * 0.92} height={size * 0.92} viewBox="0 0 24 24" fill="none"
        style={{ position: 'absolute', opacity: 0.18 }}>
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
          fill="#fff" />
      </svg>
      <span style={{ position: 'relative' }}>{wsInitials(name)}</span>
    </div>
  );
};

export default function WorkspacesScreen({
  lecturerHome = null, isLecturer = false, darkMode = false, language = 'en', currentUser,
  groups = [], activeWorkspaceId, onOpen, onContextMenu, onAskDelete,
  name, onName, deadline, onDeadline, creating = false, onCreate,
}) {
  const [hoveredWsId, setHoveredWsId] = useState(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const recentKey = `peerlytics-recent-workspaces-${currentUser?.uid || 'guest'}`;
  const [recentIds, setRecentIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem(recentKey) || '[]'); } catch { return []; }
  });
  const openWorkspace = (g) => {
    const next = [g.id, ...recentIds.filter((id) => id !== g.id)].slice(0, 4);
    setRecentIds(next);
    try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* storage unavailable */ }
    onOpen(g);
  };
  const visible = groups.filter((g) => {
    const matches = [g.name, g.courseCode, g.assignmentTitle].some((v) => String(v || '').toLowerCase().includes(query.trim().toLowerCase()));
    return matches && (filter === 'all' || (filter === 'owned' ? g.ownerId === currentUser?.uid : Boolean(effectiveDeadline(g))));
  });
  return (
    <div className="px-workspaces" style={{ overflow: 'auto' }}>
      {lecturerHome}
      {!isLecturer && <StudentOverview groups={groups} onOpen={openWorkspace} darkMode={darkMode}
        recent={recentIds.map((id) => groups.find((g) => g.id === id)).filter(Boolean)} />}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 28, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ margin: '0 0 6px', fontSize: 26, fontWeight: 700 }}>{isLecturer ? 'Workspaces' : 'My Workspaces'}</h1>
          <p style={{ margin: 0, fontSize: 13, color: darkMode ? '#9a9a9a' : '#666' }}>
            {isLecturer ? 'Manage your workspaces, invite students, and review submissions.' : 'Your collaborative workspaces. Click a workspace to open its files.'}
          </p>
        </div>
        <button type="button" data-tour="ws-new" onClick={() => setCreateOpen(true)} disabled={creating} aria-expanded={createOpen}
          style={{ background: 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: creating ? 'wait' : 'pointer' }}>
          {creating ? 'Creating…' : '+ New Workspace'}
        </button>
      </div>

      {/* Create workspace form */}
      {createOpen && <div style={{ background: darkMode ? 'rgba(28, 28, 28,0.6)' : '#fff', border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`, borderRadius: 14, padding: 20, marginBottom: 28, backdropFilter: 'blur(10px)' }}>
        <h3 style={{ margin: '0 0 14px', fontSize: 15, fontWeight: 700, color: darkMode ? '#ededed' : '#222' }}>Create a new Workspace</h3>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <input autoFocus value={name} onChange={e => onName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && onCreate()}
            placeholder="Workspace name"
            style={{ flex: 2, minWidth: 180, padding: '10px 12px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: darkMode ? '#121212' : '#fafafa', color: darkMode ? '#ededed' : '#111', fontSize: 13 }} />
          <div style={{ flex: 1, minWidth: 240 }}>
            <DeadlineInput id="new-workspace-deadline" value={deadline} onChange={onDeadline} darkMode={darkMode} language={language} />
          </div>
          <button type="button" onClick={onCreate} disabled={creating}
            style={{ background: 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: '#fff', border: 'none', padding: '10px 18px', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: creating ? 'not-allowed' : 'pointer' }}>
            Create
          </button>
          <button type="button" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</button>
        </div>
        {!isLecturer && (
          <p style={{ margin: '12px 0 0', fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }}>
            You can create unlimited free workspaces, with up to {FREE_PEOPLE} people in each.
          </p>
        )}
      </div>}

      {/* Workspace grid */}
      <div className="px-search">
        <input type="search" aria-label="Search workspaces" placeholder="Search workspaces" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Filter workspaces" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All workspaces</option>
          <option value="owned">Created by me</option>
          <option value="deadline">With deadlines</option>
        </select>
      </div>
      {groups.length > 0 && visible.length === 0 && <p role="status">No workspaces match your search. <button type="button" onClick={() => { setQuery(''); setFilter('all'); }}>Clear filters</button></p>}
      {groups.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 24px', color: darkMode ? '#9a9a9a' : '#888' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: darkMode ? '#9a9a9a' : '#888', marginBottom: 16 }}>No workspaces</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: darkMode ? '#ededed' : '#333', marginBottom: 8 }}>No workspaces yet</div>
          <div style={{ fontSize: 14 }}>{isLecturer ? 'Create your first workspace above.' : 'Create a workspace above, or wait until a teammate invites you by email.'}</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 28 }}>
        {workspaceSections(visible).map((section, index, all) => (
        <section key={section.key} aria-label={section.title}>
          {(all.length > 1 || section.assignment) && (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: darkMode ? '#ededed' : '#1a1a1a' }}>{section.title}</h2>
              {section.subtitle && <span style={{ fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }}>{section.subtitle} · {section.items.length} {section.items.length === 1 ? 'group' : 'groups'}</span>}
            </div>
          )}
        <div className="px-card-grid">
          {section.items.map(ws => {
            const isActive = activeWorkspaceId === ws.id;
            return (
              <div key={ws.id}
                onClick={() => openWorkspace(ws)}
                onContextMenu={(e) => onContextMenu(e, ws)}
                onMouseEnter={() => setHoveredWsId(ws.id)}
                onMouseLeave={() => setHoveredWsId((id) => (id === ws.id ? null : id))}
                style={{
                  position: 'relative',
                  background: darkMode ? 'rgba(28, 28, 28,0.7)' : '#fff',
                  border: `2px solid ${isActive ? '#1D9E75' : (darkMode ? '#2e2e2e' : '#e0e0e0')}`,
                  borderRadius: 14, padding: 20, cursor: 'pointer',
                  transition: 'all 0.15s',
                  boxShadow: isActive ? '0 0 0 3px rgba(29,158,117,0.15)' : 'none',
                }}>
                {/* Hover trash — delete this workspace (with confirm) */}
                {hoveredWsId === ws.id && canDeleteWorkspace(currentUser?.uid, ws) && (
                  <button
                    type="button"
                    title="Delete workspace"
                    onClick={(e) => { e.stopPropagation(); onAskDelete(ws); }}
                    className="pl-fade-in"
                    style={{
                      position: 'absolute', top: 10, right: 10, width: 28, height: 28,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      borderRadius: 7, border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                      background: darkMode ? '#161616' : '#fff', color: '#e74c3c', cursor: 'pointer', fontSize: 14,
                    }}
                  >
                    🗑
                  </button>
                )}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 }}>
                  <WorkspaceIcon name={ws.name} id={ws.id} />
                  {isActive && <span style={{ fontSize: 10, fontWeight: 700, color: '#1D9E75', background: 'rgba(29,158,117,0.12)', padding: '3px 8px', borderRadius: 6 }}>Active</span>}
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, color: darkMode ? '#ededed' : '#1a1a1a', marginBottom: 4 }}>{ws.name}</div>
                <div style={{ fontSize: 12, color: darkMode ? '#9a9a9a' : '#666', lineHeight: 1.5 }}>
                  {ws.memberIds?.length || 0} members · {effectiveDeadline(ws) ? `Due ${formatDate(effectiveDeadline(ws))}${isExtended(ws) ? ' (extended)' : ''}` : 'No deadline'}
                </div>
              </div>
            );
          })}
        </div>
        </section>
        ))}
        </div>
      )}
    </div>
  );
}
