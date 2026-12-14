// College admin: the modules lecturers teach at the institution (PEER-41), each with its class,
// lecturers, assignments, groups and next deadline, and apart from them any workspace that belongs
// to no module. Names and counts only: documents and grades stay with the lecturer.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { Card, Empty, ErrorNote, Kpi, Loading, Page, Pill, formatDate, useApi } from '../ui';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function Courses({ go }) {
  const data = useApi(() => collegeApi.getCollegeCourses(), []);
  const [search, setSearch] = useState('');
  if (data.loading) return <Loading />;

  const modules = data.data?.modules || [];
  const workspaces = data.data?.workspaces || [];
  const q = search.trim().toLowerCase();
  const shown = modules.filter((m) => !q || `${m.code} ${m.title} ${m.className} ${m.lecturers.join(' ')}`.toLowerCase().includes(q));
  const assignments = modules.reduce((n, m) => n + m.assignments, 0);
  const orphaned = modules.filter((m) => m.orphaned).length;

  return (
    <Page title="Modules" intro="The modules your lecturers teach, with their classes, assignments and groups. Content and grades stay with the lecturer.">
      <div className="stack" style={{ gap: 16 }}>
        <ErrorNote error={data.error} />
        <div className="grid3">
          <Kpi label="Modules" value={modules.length} detail={orphaned ? `${plural(orphaned, 'module')} without a lecturer` : undefined} />
          <Kpi label="Assignments" value={assignments} />
          <Kpi label="Groups" value={modules.reduce((n, m) => n + m.groups, 0)} detail={`${modules.reduce((n, m) => n + m.handedIn, 0)} handed in`} />
        </div>
        <Card>
          {modules.length > 0 && (
            <div className="filters">
              <div className="f-search">
                <label className="sr-only" htmlFor="module-search">Search modules, classes or lecturers</label>
                <input id="module-search" className="in" placeholder="Search modules, classes or lecturers" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
          )}
          {shown.length === 0 ? (
            <Empty title={q ? 'No matching modules' : 'No modules yet'}>
              {q ? null : 'A module appears here when a lecturer adds one to a class in the Modules tab.'}
            </Empty>
          ) : (
            <div className="tw">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Module</th><th scope="col">Class</th><th scope="col">Lecturer</th>
                    <th scope="col" className="r">Students</th><th scope="col" className="r">Assignments</th><th scope="col" className="r">Groups</th>
                    <th scope="col">Next deadline</th><th scope="col">Plan</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((m) => (
                    <tr key={m.id}>
                      <td>{m.code ? <span className="mono">{m.code}</span> : null}<strong style={{ display: 'block' }}>{m.title}</strong></td>
                      <td>{m.className || '—'}</td>
                      <td>
                        {m.lecturers.join(', ') || null}
                        {m.orphaned && (
                          <span style={{ display: 'block' }}>
                            <Pill tone="warn">Needs a lecturer</Pill>{' '}
                            {go ? <button type="button" className="linkish" onClick={() => go('ca-classes')}>Hand over</button> : null}
                          </span>
                        )}
                      </td>
                      <td className="r num">{m.students}</td>
                      <td className="r num">{m.assignments}</td>
                      <td className="r num">{m.groups}{m.groups ? <span className="s">{m.handedIn} handed in</span> : null}</td>
                      <td>{m.nextDeadline ? formatDate(m.nextDeadline) : <span className="s">None</span>}</td>
                      <td>{m.covered ? <Pill tone="ok">Has a seat</Pill> : <Pill tone="warn">Not covered</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {workspaces.length > 0 && (
          <Card title="Workspaces outside modules">
            <p className="hint" style={{ margin: '0 0 8px' }}>Workspaces your lecturers made themselves, not for a module’s assignment.</p>
            <div className="tw">
              <table className="table">
                <thead><tr><th scope="col">Workspace</th><th scope="col">Lecturer</th><th scope="col" className="r">Students</th><th scope="col">Deadline</th><th scope="col">Plan</th></tr></thead>
                <tbody>
                  {workspaces.map((w) => (
                    <tr key={w.id}>
                      <td><strong>{w.name}</strong></td>
                      <td>{w.lecturers.join(', ') || '—'}</td>
                      <td className="r num">{w.students}</td>
                      <td>{w.deadline ? formatDate(w.deadline) : '—'}</td>
                      <td>{w.covered ? <Pill tone="ok">Has a seat</Pill> : <Pill tone="warn">Not covered</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </Page>
  );
}
