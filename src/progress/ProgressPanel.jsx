// PEER-57: "My progress" for students: their own writing time, edits, pastes, tasks, hand-ins and
// grades in every workspace, read once when the page opens (getMyProgress). The same records the
// lecturer sees after hand-in; counts only.
import React, { useEffect, useState } from 'react';
import { getMyProgress } from '../firebase/firestoreService';
import { byModule, formatMinutes, progressRow, progressTotals } from './progress';
import { ProgressBars, ProgressLayout, ProgressRing } from './ProgressCharts';

export default function ProgressPanel({ uid, groups, darkMode, onOpenWorkspace }) {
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
        ['Tasks done', totals.tasksAssigned ? `${totals.tasksDone} of ${totals.tasksAssigned}` : 'None given'],
        ['Pastes recorded', totals.pastes.toLocaleString()],
        ['Handed in', `${totals.handedIn} of ${totals.workspaces}`],
      ]
    : [];
  const th = { textAlign: 'left', fontSize: 12, fontWeight: 600, color: sub, padding: '6px 10px 6px 0', borderBottom: `1px solid ${line}` };
  const td = { fontSize: 13, padding: '8px 10px 8px 0', borderBottom: `1px solid ${line}`, verticalAlign: 'top' };
  const num = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };

  return (
    <div>
      <h1 style={{ margin: '0 0 6px', fontSize: 28, fontWeight: 700 }}>My progress</h1>
      <p style={{ margin: '0 0 20px', fontSize: 13, color: sub, maxWidth: 720 }}>
        Your own numbers in every workspace. These are the same records your lecturer sees after you hand in. Peerlytics counts time, edits and pastes; it never records the keys you press.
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
                format={(n) => `${n}/10`} items={rows.filter((r) => !r.gradeHidden && r.grade != null).map((r) => ({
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
          {byModule(rows).map(({ module, rows: list }) => (
            <section className="pg-rows" key={module || 'none'} aria-label={module || 'Not in a module'} style={{ ...card, marginBottom: 16, overflowX: 'auto' }}>
              <h2 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 700 }}>{module || 'Not in a module'}</h2>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th scope="col" style={th}>Work</th>
                    <th scope="col" style={{ ...th, textAlign: 'right' }}>Writing time</th>
                    <th scope="col" style={{ ...th, textAlign: 'right' }}>Edits</th>
                    <th scope="col" style={{ ...th, textAlign: 'right' }}>Tasks done</th>
                    <th scope="col" style={{ ...th, textAlign: 'right' }}>Pastes</th>
                    <th scope="col" style={th}>Handed in</th>
                    <th scope="col" style={{ ...th, textAlign: 'right' }}>Grade</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td style={td}>
                        {onOpenWorkspace ? (
                          <button type="button" className="pe-text-btn" style={{ fontSize: 13, padding: 0, textAlign: 'left' }} onClick={() => onOpenWorkspace(r.id)}>{r.title}</button>
                        ) : r.title}
                        {r.workspace && r.workspace !== r.title && <div style={{ fontSize: 11, color: sub }}>{r.workspace}</div>}
                      </td>
                      <td data-label="Writing time" style={num}>{formatMinutes(r.minutes)}</td>
                      <td data-label="Edits" style={num}>{r.edits}</td>
                      <td data-label="Tasks done" style={num}>{r.tasksAssigned ? `${r.tasksDone} of ${r.tasksAssigned}` : '–'}</td>
                      <td data-label="Pastes" style={num}>{r.pastes}</td>
                      <td data-label="Handed in" style={td}>{r.handedIn ? 'Yes' : 'Not yet'}</td>
                      <td data-label="Grade" style={num}>{r.gradeHidden ? <span style={{ color: sub }}>Not released yet</span> : r.grade == null ? <span style={{ color: sub }}>No grade yet</span> : `${r.grade}/10`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <p style={{ fontSize: 12, color: sub, maxWidth: 720 }}>
            Writing time and edits are counted while you write; a paste is listed when text is pasted in. These numbers are part of how a grade is suggested, and your lecturer decides the grade.
          </p>
        </>
      )}
    </div>
  );
}
