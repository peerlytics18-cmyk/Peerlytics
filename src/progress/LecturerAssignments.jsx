import React, { useEffect, useMemo, useState } from 'react';
import { getMyProgress } from '../firebase/firestoreService';
import { isAnonymous } from '../utils/anonymous';
import { formatMinutes } from './progress';
import { AssignmentReportDialog } from './AssignmentBrowser';

export default function LecturerAssignments({ groups, submissions, nameOf, darkMode }) {
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [className, setClassName] = useState('all');
  const [metrics, setMetrics] = useState(null);
  const [report, setReport] = useState(null);
  const students = useMemo(() => {
    const map = new Map();
    groups.forEach((g) => {
      const groupSubs = submissions.filter((s) => s.workspaceId === g.id);
      const ids = new Set([...(g.memberIds || []), ...groupSubs.map((s) => s.submittedBy || s.userId).filter(Boolean)]);
      ids.forEach((uid) => {
        const key = isAnonymous(g) ? `${g.id}:${uid}` : uid;
        const sub = groupSubs.find((s) => (s.submittedBy || s.userId) === uid);
        const name = nameOf(g.id, uid, g.memberNames?.[uid] || sub?.submittedByName || 'Student');
        const entry = map.get(key) || { key, uid, name, groups: [] };
        entry.groups.push(g);
        map.set(key, entry);
      });
    });
    return [...map.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
  }, [groups, submissions, nameOf]);
  const student = students.find((s) => s.key === selected);
  const groupKey = (student?.groups || []).filter((g) => submissions.some((s) => s.workspaceId === g.id)).map((g) => g.id).join(',');
  useEffect(() => {
    let active = true;
    setMetrics(null);
    if (!student) return undefined;
    const ids = groupKey ? groupKey.split(',') : [];
    getMyProgress(student.uid, ids).then((data) => { if (active) setMetrics(data); })
      .catch(() => { if (active) setMetrics({}); });
    return () => { active = false; };
    // Reload when the selected student's workspaces change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, groupKey]);
  const classes = [...new Set(groups.map((g) => g.className).filter(Boolean))].sort();
  const visible = students.filter((s) => (className === 'all' || s.groups.some((g) => g.className === className)) &&
    String(s.name).toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="ab-browser" data-theme={darkMode ? 'dark' : 'light'}>
    <h2>Student assignments</h2>
    <p className="ab-muted">Select a student to review their assignments and reports.</p>
    <div className="ab-filters">
      <input aria-label="Search students" placeholder="Search students" value={search} onChange={(e) => setSearch(e.target.value)} />
      <select aria-label="Filter class" value={className} onChange={(e) => { setClassName(e.target.value); setSelected(''); }}>
        <option value="all">All classes</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <select aria-label="Select student" value={selected} onChange={(e) => { setSelected(e.target.value); setReport(null); }}>
        <option value="">Choose a student</option>
        {student && !visible.some((s) => s.key === selected) && <option value={student.key}>{student.name}</option>}
        {visible.map((s) => <option key={s.key} value={s.key}>{s.name}{isAnonymous(s.groups[0]) ? ` · ${s.groups[0].name}` : ''}</option>)}
      </select>
    </div>
    {!visible.length && <p className="ab-muted">No matching students.</p>}
    {student && <div className="ab-list">{student.groups.filter((g) => className === 'all' || g.className === className).map((g) => {
      const subs = submissions.filter((s) => s.workspaceId === g.id && (!g.individual || (s.submittedBy || s.userId) === student.uid));
      const data = metrics?.[g.id];
      return <details className="ab-item" key={g.id}>
        <summary className="ab-summary"><span><strong>{g.assignmentTitle || g.name}</strong><small>{g.courseCode || g.name}</small></span>
          <span className="ab-badge">{subs.length ? 'Submitted' : 'Not submitted'}</span></summary>
        <div className="ab-details">
          {data ? <div className="ab-metrics"><span>Writing time <strong>{formatMinutes(data.metrics?.timeSpent)}</strong></span>
            <span>Edits <strong>{data.metrics?.edits || 0}</strong></span>
            <span>Tasks <strong>{data.tasks?.assigned ? `${data.tasks.done}/${data.tasks.assigned}` : '—'}</strong></span>
            <span>Grade <strong>{data.grade == null ? 'Pending' : `${data.grade}/10`}</strong></span></div>
            : <p className="ab-muted">{!subs.length ? 'Progress details are available after hand-in.' : metrics ? 'Progress details unavailable.' : 'Loading progress…'}</p>}
          {subs.length ? <ul className="ab-history">{subs.map((s) => <li key={s.id}>
            <span>{s.fileName || s.folderName || 'Submission'}</span>
            {s.reportId ? <button type="button" className="ab-button" onClick={() => setReport(s)}>View AI report</button> : <small>Report unavailable</small>}
          </li>)}</ul> : <p className="ab-muted">No submission from this student yet.</p>}
        </div>
      </details>;
    })}</div>}
    {report && <AssignmentReportDialog submission={report} darkMode={darkMode}
      nameOf={(uid, name) => nameOf(report.workspaceId, uid, name)} onClose={() => setReport(null)} />}
  </section>;
}
