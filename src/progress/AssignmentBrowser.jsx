import React, { useEffect, useMemo, useState } from 'react';
import { subscribeReportsByGroup } from '../firebase/firestoreService';
import ReportCard from '../components/ReportCard';
import LecturerComments from '../feedback/LecturerComments';
import { maskPastes, maskReport } from '../utils/anonymous';
import { formatMinutes } from './progress';
import './assignment-browser.css';

export function AssignmentReportDialog({ submission, gradeHidden = false, studentView = false, nameOf, darkMode, onClose }) {
  const [report, setReport] = useState(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!submission?.workspaceId) return undefined;
    return subscribeReportsByGroup(submission.workspaceId, (reports) => {
      const found = reports.find((r) => r.id === submission.reportId) || null;
      setReport(found && nameOf ? maskReport(found, nameOf) : found);
      setLoaded(true);
    });
  }, [submission?.workspaceId, submission?.reportId, nameOf]);
  useEffect(() => {
    const closeOnEscape = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);
  return (
    <div className="ab-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="ab-dialog" data-theme={darkMode ? 'dark' : 'light'} role="dialog" aria-modal="true" aria-label="Assignment report">
        <div className="ab-dialog-head"><strong>{submission.fileName || submission.folderName || 'Assignment report'}</strong>
          <button type="button" className="ab-button" onClick={onClose}>Close</button></div>
        {report ? <>
          {studentView && <LecturerComments groupId={submission.workspaceId} darkMode={darkMode} />}
          <ReportCard report={report} pasteEvents={nameOf ? maskPastes(report.meta?.pasteEvents || [], nameOf) : undefined}
          documentHtml={submission.documentContent?.html || ''}
          documentText={submission.documentContent?.text || ''} gradeHidden={gradeHidden} darkMode={darkMode} />
        </>
          : <p role="status">{loaded ? 'The report is not available yet.' : 'Loading report…'}</p>}
      </section>
    </div>
  );
}

export default function AssignmentBrowser({ rows, darkMode, onOpenWorkspace, uid }) {
  const [search, setSearch] = useState('');
  const [module, setModule] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('deadline');
  const [expanded, setExpanded] = useState({});
  const [limit, setLimit] = useState(10);
  const [report, setReport] = useState(null);
  const modules = useMemo(() => [...new Set(rows.map((r) => r.module).filter(Boolean))].sort(), [rows]);
  const filtered = rows.filter((r) => (module === 'all' || r.module === module) &&
    (status === 'all' || (status === 'submitted' ? r.handedIn : !r.handedIn)) &&
    `${r.title} ${r.workspace} ${r.module}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => sort === 'name' ? a.title.localeCompare(b.title) :
      (Date.parse(a.deadline) || Infinity) - (Date.parse(b.deadline) || Infinity) || a.title.localeCompare(b.title));
  const change = (setter) => (e) => { setter(e.target.value); setLimit(10); };
  return (
    <section className="ab-browser" data-theme={darkMode ? 'dark' : 'light'}>
      <h2>Assignment reports</h2>
      <p className="ab-muted">Find an assignment and expand it to see progress, submissions and reports.</p>
      <div className="ab-filters">
        <input aria-label="Search assignments" placeholder="Search assignments" value={search} onChange={change(setSearch)} />
        <select aria-label="Filter by module" value={module} onChange={change(setModule)}>
          <option value="all">All modules</option>{modules.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select aria-label="Filter by status" value={status} onChange={change(setStatus)}>
          <option value="all">All statuses</option><option value="submitted">Submitted</option><option value="open">Not submitted</option>
        </select>
        <select aria-label="Sort assignments" value={sort} onChange={change(setSort)}>
          <option value="deadline">Deadline first</option><option value="name">Name A–Z</option>
        </select>
      </div>
      <p className="ab-muted">{filtered.length} assignments</p>
      {!filtered.length && <p role="status">No matching assignments.</p>}
      <div className="ab-list">{filtered.slice(0, limit).map((r) => (
        <div className="ab-item" key={r.id}>
          <button type="button" className="ab-summary" aria-expanded={Boolean(expanded[r.id])}
            onClick={() => setExpanded((v) => ({ ...v, [r.id]: !v[r.id] }))}>
            <span><strong>{r.title}</strong><small>{[r.module, r.workspace !== r.title && r.workspace].filter(Boolean).join(' · ')}</small></span>
            <span className="ab-badge">{r.handedIn ? 'Submitted' : 'Not submitted'}</span><span aria-hidden="true">{expanded[r.id] ? '−' : '+'}</span>
          </button>
          {expanded[r.id] && <div className="ab-details">
            <div className="ab-metrics"><span>Writing time <strong>{formatMinutes(r.minutes)}</strong></span>
              <span>Edits <strong>{r.edits}</strong></span><span>Pastes <strong>{r.pastes}</strong></span>
              <span>Tasks <strong>{r.tasksAssigned ? `${r.tasksDone}/${r.tasksAssigned}` : '—'}</strong></span>
              <span>Grade <strong>{r.gradeHidden ? 'Not released' : r.grade == null ? 'Pending' : `${r.grade}/10`}</strong></span></div>
            <div className="ab-actions">
              {onOpenWorkspace && <button type="button" className="ab-button" onClick={() => onOpenWorkspace(r.id)}>Open workspace</button>}
            </div>
            <AssignmentHistory row={r} uid={uid} onReport={(s) => setReport({ submission: s, gradeHidden: r.gradeHidden, studentView: true })} />
          </div>}
        </div>
      ))}</div>
      {filtered.length > limit && <button type="button" className="ab-button" onClick={() => setLimit((n) => n + 10)}>Show more</button>}
      {report && <AssignmentReportDialog {...report} darkMode={darkMode} onClose={() => setReport(null)} />}
    </section>
  );
}

// Read the expanded workspace's reports on demand so older assignments remain reachable.
function AssignmentHistory({ row, uid, onReport }) {
  const [reports, setReports] = useState(null);
  useEffect(() => {
    if (!row.handedIn) return undefined;
    return subscribeReportsByGroup(row.id, (items) => setReports(items.filter((r) => r.userId === uid)));
  }, [row.id, row.handedIn, uid]);
  const submissions = row.submissions || [];
  const known = new Set(submissions.map((s) => s.reportId));
  const older = (reports || []).filter((r) => !known.has(r.id)).map((r) => ({
    id: r.id, reportId: r.id, workspaceId: row.id, fileName: r.meta?.fileName || r.fileName,
    submittedAt: r.submittedAt || r.updatedAt, documentContent: r.documentContent,
  }));
  const all = [...submissions, ...older];
  if (!row.handedIn && !all.length) return <p className="ab-muted">No submissions yet.</p>;
  return <div>
    <strong>Submission history</strong>
    {all.length > 0 && <ul className="ab-history">{all.map((s) => <li key={s.id}>
      <span>{s.fileName || s.folderName || 'Submission'}{s.submittedAt ? ` · ${new Date(s.submittedAt).toLocaleDateString()}` : ''}</span>
      {s.reportId ? <button type="button" className="ab-button" onClick={() => onReport(s)}>View AI report</button> : <small>Report unavailable</small>}
    </li>)}</ul>}
    {!reports && row.handedIn && <p className="ab-muted" role="status">Loading report history…</p>}
    {reports && !all.length && <p className="ab-muted">No report history available.</p>}
  </div>;
}
