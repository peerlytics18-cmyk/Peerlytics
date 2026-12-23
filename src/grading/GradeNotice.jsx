import React, { useEffect, useState } from 'react';
import { subscribeGradeOverrides } from '../firebase/firestoreService';
import { partNoteList } from './grading';
import { workspaceTitle } from '../utils/workspaceTitle';
import '../progress/assignment-browser.css';

export default function GradeNotice({ group, uid, darkMode, onClose, onProgress }) {
  const [record, setRecord] = useState(undefined);
  useEffect(() => subscribeGradeOverrides(group.id, (grades) => setRecord(grades.__records?.[uid] || null)), [group.id, uid]);
  useEffect(() => {
    const close = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  const notes = partNoteList(record?.partNotes);
  return <div className="ab-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="ab-dialog" data-theme={darkMode ? 'dark' : 'light'} role="dialog" aria-modal="true" aria-label="Your released grade">
      <div className="ab-dialog-head"><strong>Your grade</strong><button type="button" className="ab-button" onClick={onClose}>Close</button></div>
      <h2>{workspaceTitle(group)}</h2>
      {record === undefined ? <p role="status">Loading grade…</p> : record?.grade != null ? <>
        <p className="ab-grade-value">{record.grade}/10</p>
        {record.overrideReason && <p><strong>Lecturer’s note</strong> · {record.overrideReason}</p>}
        {notes.map((n) => <p key={n.key}><strong>{n.label}</strong> · {n.text}</p>)}
      </> : <p role="status">Your grade is not available yet.</p>}
      <button type="button" className="ab-button" onClick={onProgress}>View my progress</button>
    </section>
  </div>;
}
