// PEER-57: "My progress" for students: their own writing time, edits, pastes, tasks, hand-ins and
// grades in every workspace, read once when the page opens (getMyProgress). The same records the
// lecturer sees after hand-in; counts only.
import React, { useEffect, useState } from 'react';
import { getMyProgress } from '../firebase/firestoreService';
import { formatMinutes, progressRow, progressTotals } from './progress';
import AssignmentBrowser from './AssignmentBrowser';
import { ProgressBars, ProgressLayout, ProgressRing } from './ProgressCharts';

export default function ProgressPanel({ uid, groups, submissions = [], darkMode, onOpenWorkspace }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const ids = (groups || []).filter((g) => g.memberIds?.includes(uid)).map((g) => g.id).join(',');

  useEffect(() => {
    let on = true;
    const mine = (groups || []).filter((g) => g.memberIds?.includes(uid));
    setError('');
    getMyProgress(uid, mine.map((g) => g.id))
      .then((data) => on && setRows(mine.map((g) => progressRow(g, data[g.id]))))
      .catch(() => on && setError('Your progress could not be loaded. Try again in a moment.'));
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again only when the workspaces change
  }, [uid, ids]);

  const sub = darkMode ? '#9a9a9a' : '#5f6b66';
  const line = darkMode ? '#333' : '#dfe5e2';
  const card = { border: `1px solid ${line}`, borderRadius: 12, padding: '14px 16px', background: darkMode ? '#1a1a1a' : '#fff' };
  const totals = rows ? progressTotals(rows) : null;
  const tiles = totals
    ? [
        ['Writing time', formatMinutes(totals.minutes)],
        ['Edits', totals.edits.toLocaleString()],
        ['Tasks completed', totals.tasksAssigned ? `${totals.tasksDone} of ${totals.tasksAssigned}` : 'None assigned'],
        ['Pastes recorded', totals.pastes.toLocaleString()],
        ['Assignments submitted', `${totals.handedIn} of ${totals.workspaces}`],
      ]
    : [];

  return (
    <div>
      <h1 style={{ margin: '0 0 6px', fontSize: 28, fontWeight: 700 }}>My progress</h1>
      <p style={{ margin: '0 0 20px', fontSize: 13, color: sub, maxWidth: 720 }}>
        See what you have submitted, how your writing is progressing, and where to find each report. Open an assignment below for its details.
      </p>
      {error && <p role="alert" style={{ color: '#b42318', fontSize: 13 }}>{error}</p>}
      {!rows && !error && <p role="status" style={{ color: sub }}>Loading…</p>}
      {rows && rows.length === 0 && (
        <div style={{ ...card, textAlign: 'center', padding: '48px 24px', color: sub }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6, color: darkMode ? '#ededed' : '#333' }}>Nothing yet</div>
          Join a group from Modules and start writing; your numbers show here.
        </div>
      )}
      {rows && rows.length > 0 && (
        <>
          <ul aria-label="Totals" style={{ listStyle: 'none', margin: '0 0 24px', padding: 0, display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            {tiles.map(([label, value]) => (
              <li key={label} style={card}>
                <div style={{ fontSize: 12, color: sub, marginBottom: 4 }}>{label}</div>
                <div style={{ fontSize: 22, fontWeight: 700 }}>{value}</div>
              </li>
            ))}
          </ul>
          <ProgressLayout darkMode={darkMode}>
            <ProgressRing title="Hand-in progress" description="Workspaces handed in to your lecturer."
              center={`${totals.handedIn}/${totals.workspaces}`} caption="handed in"
              segments={[
                { label: 'Handed in', value: totals.handedIn },
                { label: 'Not yet', value: totals.workspaces - totals.handedIn },
              ]} />
            <ProgressBars title="Writing time" description="Recorded writing time by workspace."
              format={formatMinutes} items={[...rows].sort((a, b) => b.minutes - a.minutes).map((r) => ({
                id: r.id, label: r.workspace || r.title, value: r.minutes,
              }))} />
            {rows.filter((r) => !r.gradeHidden && r.grade != null).length > 0 && (
              <ProgressBars title="Released grades" description="Grades out of 10 for each workspace."
                maxValue={10} format={(n) => `${n}/10`} items={rows.filter((r) => !r.gradeHidden && r.grade != null).map((r) => ({
                  id: r.id, label: r.title, value: r.grade,
                }))} />
            )}
          </ProgressLayout>
          {totals.tasksAssigned > 0 && (
            <div className="pg-task-progress">
              <strong>Tasks completed</strong>
              <span>{totals.tasksDone} of {totals.tasksAssigned} ({Math.round(totals.tasksDone / totals.tasksAssigned * 100)}%)</span>
              <progress aria-label="Tasks completed" value={totals.tasksDone} max={totals.tasksAssigned} />
            </div>
          )}
          <AssignmentBrowser uid={uid} darkMode={darkMode} onOpenWorkspace={onOpenWorkspace}
            rows={rows.map((r) => ({ ...r, submissions: submissions.filter((s) => s.workspaceId === r.id) }))} />
          <p style={{ fontSize: 12, color: sub, maxWidth: 720 }}>
            Writing time and edits are counted while you write; a paste is listed when text is pasted in. These numbers are part of how a grade is suggested, and your lecturer decides the grade.
          </p>
        </>
      )}
    </div>
  );
}
