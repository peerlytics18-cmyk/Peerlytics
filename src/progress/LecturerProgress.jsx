import React, { useMemo } from 'react';
import { ProgressBars, ProgressLayout, ProgressRing } from './ProgressCharts';
import LecturerAssignments from './LecturerAssignments';

export default function LecturerProgress({ groups = [], submissions = [], uid, darkMode, nameOf }) {
  const data = useMemo(() => {
    const handedIn = new Set(submissions.map((s) => s.workspaceId).filter(Boolean));
    const mine = groups.filter((g) => g.assignmentId && (g.lecturerIds || []).includes(uid));
    const modules = new Map();
    let done = 0;
    for (const g of mine) {
      const submitted = handedIn.has(g.id) || (g.submittedToLecturers || []).includes(uid);
      if (submitted) done++;
      const key = g.courseCode || 'Other workspaces';
      const entry = modules.get(key) || { id: key, label: key, value: 0, total: 0 };
      entry.total++;
      if (submitted) entry.value++;
      modules.set(key, entry);
    }
    return { total: mine.length, done, modules: [...modules.values()].sort((a, b) => a.label.localeCompare(b.label)) };
  }, [groups, submissions, uid]);

  return (
    <div className="pg-lecturer" data-theme={darkMode ? 'dark' : 'light'}>
      <h1>Class progress</h1>
      <p className="pg-intro">Track workspace hand-ins across your classes. Each workspace counts once.</p>
      {data.total ? <>
        <ProgressLayout darkMode={darkMode}>
          <ProgressRing title="Hand-in status" description="Status of your available workspaces."
            center={`${data.done}/${data.total}`} caption="handed in"
            segments={[
              { label: 'Handed in', value: data.done },
              { label: 'Not yet', value: data.total - data.done },
            ]} />
          <ProgressBars title="Hand-ins by module" description="Number of workspaces handed in per module."
            items={data.modules} />
        </ProgressLayout>
        <section className="pg-module-list">
          <h2>Module breakdown</h2>
          {data.modules.map((m) => <div key={m.id}>
            <strong>{m.label}</strong><span>{m.value} of {m.total} handed in</span>
          </div>)}
        </section>
        <LecturerAssignments groups={groups.filter((g) => g.assignmentId && (g.lecturerIds || []).includes(uid))}
          submissions={submissions} nameOf={nameOf} darkMode={darkMode} />
      </> : <p>No workspaces are available for your classes yet.</p>}
    </div>
  );
}
