// College admin: the institution's classes (1IT, 4EE…) with their lecturers, how many students
// joined each, and the modules taught in them (PEER-36). Names and counts only: documents and
// grades stay with the lecturer. Lecturers make classes; this screen only reads them.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { Card, Empty, ErrorNote, Kpi, Loading, Page, formatDate, useApi } from '../ui';

export default function Classes() {
  const data = useApi(() => collegeApi.getCollegeClasses(), []);
  const [search, setSearch] = useState('');
  if (data.loading) return <Loading />;

  const classes = data.data?.classes || [];
  const q = search.trim().toLowerCase();
  const shown = classes.filter(
    (c) => !q || c.name.toLowerCase().includes(q) || c.lecturers.some((l) => l.toLowerCase().includes(q)) || c.modules.some((m) => `${m.code} ${m.title}`.toLowerCase().includes(q))
  );
  const modules = classes.reduce((n, c) => n + c.modules.length, 0);

  return (
    <Page title="Classes" intro="Classes your lecturers made, with how many students joined each and the modules taught in them. Lecturers manage their own classes.">
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={data.error} />
        <div className="grid3">
          <Kpi label="Classes" value={classes.length} />
          <Kpi label="Students in classes" value={(data.data?.students ?? 0).toLocaleString('en-IN')} detail="Each student is in one class" />
          <Kpi label="Modules" value={modules} />
        </div>
        <Card>
          {classes.length > 0 && (
            <div className="filters">
              <div className="f-search">
                <label className="sr-only" htmlFor="class-search">Search classes, lecturers or modules</label>
                <input id="class-search" className="in" placeholder="Search classes, lecturers or modules" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
          )}
          {shown.length === 0 ? (
            <Empty title={q ? 'No matching classes' : 'No classes yet'}>
              {q ? null : 'When a lecturer makes a class in the Modules tab, it appears here with its students.'}
            </Empty>
          ) : (
            <div className="tw">
              <table className="table">
                <thead>
                  <tr><th scope="col">Class</th><th scope="col">Lecturers</th><th scope="col" className="r">Students</th><th scope="col">Modules</th></tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.name}</strong>{c.createdAt && <span className="s">Made {formatDate(c.createdAt)}</span>}</td>
                      <td>{c.lecturers.length ? c.lecturers.join(', ') : <span className="s">None</span>}</td>
                      <td className="r num">{c.students}</td>
                      <td>
                        {c.modules.length === 0 ? (
                          <span className="s">None yet</span>
                        ) : (
                          <ul className="plain">
                            {c.modules.map((m) => (
                              <li key={m.id}>{m.code ? <span className="mono">{m.code}</span> : null} {m.title}{m.lecturer ? <span className="s">{m.lecturer}</span> : null}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </Page>
  );
}
