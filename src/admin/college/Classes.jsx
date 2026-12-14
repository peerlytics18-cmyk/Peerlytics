// College admin: the institution's classes (1IT, 4EE…) with their lecturers, how many students
// joined each, and the modules taught in them (PEER-36). Names and counts only: documents and
// grades stay with the lecturer. Lecturers make classes; this screen only reads them, except
// PEER-41: classes and modules still held by someone who is no longer a lecturer here (their
// account was deleted or removed) can be handed to one of the college's lecturers.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { reasonError, successorError, successorOptions } from '../adminLogic';
import { Banner, Button, Card, Empty, ErrorNote, Field, Kpi, Loading, Modal, Page, Pill, SuccessorField, formatDate, useAction, useApi } from '../ui';

export default function Classes() {
  const data = useApi(() => collegeApi.getCollegeClasses(), []);
  const people = useApi(() => collegeApi.getCollegeLecturers(), []);
  const { busy, run } = useAction();
  const [search, setSearch] = useState('');
  const [handing, setHanding] = useState(null); // { former, successorId, reason, errors }
  if (data.loading) return <Loading />;

  const former = data.data?.formerLecturers || [];
  const options = successorOptions(people.data?.lecturers || [], { uid: handing?.former.uid });
  const handOver = async () => {
    const errors = {};
    const s = successorError(true, handing.successorId);
    if (s) errors.successor = s;
    const r = reasonError(handing.reason);
    if (r) errors.reason = r;
    if (Object.keys(errors).length) return setHanding((h) => ({ ...h, errors }));
    const to = options.find((o) => o.uid === handing.successorId);
    const done = await run(
      () => collegeApi.handOverFormer(handing.former.uid, { successorId: handing.successorId, reason: handing.reason.trim() }),
      `${to?.name || 'The lecturer'} now has ${handing.former.name}’s classes and modules.`
    );
    if (done.ok) {
      setHanding(null);
      data.reload();
    }
  };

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
        {former.length > 0 && (
          <Card title="Classes and modules without their lecturer">
            <Banner tone="warn" title={`${former.length === 1 ? 'One person' : `${former.length} people`} no longer a lecturer here still ${former.length === 1 ? 'holds' : 'hold'} classes or modules.`}>
              Nobody can edit or delete those until you hand them to one of your lecturers.
            </Banner>
            <div className="tw">
              <table className="table">
                <thead><tr><th scope="col">Former lecturer</th><th scope="col">Classes</th><th scope="col">Modules</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {former.map((f) => (
                    <tr key={f.uid}>
                      <td><strong>{f.name}</strong><span className="s">No longer a lecturer here</span></td>
                      <td>{f.classes.length ? f.classes.join(', ') : <span className="s">None</span>}</td>
                      <td>{f.modules.length ? f.modules.join(', ') : <span className="s">None</span>}</td>
                      <td>
                        <div className="acts">
                          <Button size="sm" onClick={() => setHanding({ former: f, successorId: '', reason: '', errors: {} })} disabled={busy}>Hand over</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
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
                      <td><strong>{c.name}</strong>{c.orphaned && <> <Pill tone="warn">Needs a lecturer</Pill></>}{c.createdAt && <span className="s">Made {formatDate(c.createdAt)}</span>}</td>
                      <td>{c.lecturers.length ? c.lecturers.join(', ') : <span className="s">None</span>}</td>
                      <td className="r num">{c.students}</td>
                      <td>
                        {c.modules.length === 0 ? (
                          <span className="s">None yet</span>
                        ) : (
                          <ul className="plain">
                            {c.modules.map((m) => (
                              <li key={m.id}>{m.code ? <span className="mono">{m.code}</span> : null} {m.title}{m.orphaned ? <> <Pill tone="warn">Needs a lecturer</Pill></> : null}{m.lecturer ? <span className="s">{m.lecturer}</span> : null}</li>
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

      {handing && (
        <Modal
          title={`Hand over ${handing.former.name}’s classes and modules`}
          onClose={() => setHanding(null)}
          footer={<><Button variant="secondary" onClick={() => setHanding(null)}>Cancel</Button><Button onClick={handOver} disabled={busy || options.length === 0}>Hand over</Button></>}
        >
          <ErrorNote error={people.error} />
          <SuccessorField
            options={options}
            value={handing.successorId}
            required
            error={handing.errors.successor}
            onChange={(successorId) => setHanding((h) => ({ ...h, successorId, errors: { ...h.errors, successor: '' } }))}
          />
          <Field label="Reason (written to the audit log)" error={handing.errors.reason}>
            <textarea value={handing.reason} onChange={(e) => setHanding((h) => ({ ...h, reason: e.target.value, errors: { ...h.errors, reason: '' } }))} />
          </Field>
        </Modal>
      )}
    </Page>
  );
}
