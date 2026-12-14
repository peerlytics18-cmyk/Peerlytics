// PEER-43: the paste events behind a student's paste figure, in "Why this grade?".
import React from 'react';
import { pasteEventsFor } from './pasteEvents';
import { formatDateTime } from '../utils/workspaceHelpers';

export default function PasteEventList({ events = [], uid, darkMode = false }) {
  const list = pasteEventsFor(events, uid);
  const sub = darkMode ? '#9a9a9a' : '#666';
  return (
    <section aria-label="Paste events" style={{ marginBottom: 14, fontSize: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, color: darkMode ? '#ededed' : '#222' }}>
        Paste events ({list.length})
      </div>
      {list.length === 0 ? (
        <p style={{ margin: 0, color: sub }}>No pastes recorded for this student in the handed-in file.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
          {list.map((e, i) => (
            <li key={`${e.at}-${i}`} style={{ padding: '6px 10px', borderRadius: 6, borderLeft: `3px solid ${e.large ? '#e74c3c' : '#1D9E75'}`, background: darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}>
              <span style={{ color: sub }}>{e.at ? formatDateTime(new Date(e.at)) : 'Time not recorded'} · {e.size} characters · {e.large ? 'large' : 'small'}</span>
              {e.preview && <div style={{ marginTop: 2, color: darkMode ? '#d4d4d4' : '#333', overflowWrap: 'anywhere' }}>“{e.preview}”</div>}
            </li>
          ))}
        </ul>
      )}
      <p style={{ margin: '6px 0 0', color: sub }}>Pasting is recorded, not where the text came from. Up to 20 pastes per handed-in file are kept.</p>
    </section>
  );
}
