// A pilot's admin: add students by email address, with a class if there is one, and remove them
// (PEER-52). Only shown for an institution in a pilot test; the backend refuses for any other.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { useFlag } from '../../flags/FlagsProvider';
import StudentCsvImport from './StudentCsvImport';
import Icon from '../icons';
import { Button, Card, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, formatDate, useAction, useApi } from '../ui';

export default function Students() {
  const list = useApi(() => collegeApi.getCollegeStudents(), []);
  const { busy, run } = useAction();
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [adding, setAdding] = useState(null); // { email, classId, error }
  const [asking, setAsking] = useState(null); // { student } or { email }: confirm before it happens
  const [importing, setImporting] = useState(false); // PEER-54
  const csvEnabled = useFlag('csv_invite_enabled');

  if (list.loading && !list.data) return <Loading />;
  const { students = [], invites = [], classes = [], pilot = false } = list.data || {};
  const q = search.trim().toLowerCase();
  const shown = students.filter((s) => (classFilter === 'all' || s.classId === classFilter) &&
    (!q || `${s.name} ${s.email} ${s.className}`.toLowerCase().includes(q)));

  const add = async () => {
    const email = adding.email.trim().toLowerCase();
    if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) return setAdding((a) => ({ ...a, error: 'Enter their email address.' }));
    const r = await run(() => collegeApi.inviteStudent({ email, classId: adding.classId || null }));
    if (!r.ok) return undefined;
    setAdding({ email: '', classId: adding.classId, error: '', added: { email, emailed: r.result.emailed } });
    return list.reload();
  };

  const confirm = async () => {
    const { student, email } = asking;
    const r = student
      ? await run(() => collegeApi.removeStudent(student.uid), `${student.name} is removed.`)
      : await run(() => collegeApi.withdrawInvite(email), `Invitation to ${email} withdrawn.`);
    if (!r.ok) return;
    setAsking(null);
    list.reload();
  };

  const resend = async (email) => {
    const r = await run(() => collegeApi.resendInvite(email), `Invitation emailed to ${email} again.`);
    if (r.ok) list.reload();
  };

  if (list.data && !pilot) {
    return <Page title="Students"><Card><Empty title="Students join by themselves">They use the class code their lecturer gives them.</Empty></Card></Page>;
  }

  return (
    <Page
      title="Students"
      intro="Add students by email address. They can also join with the class code their lecturer gives them."
      actions={<>
        {csvEnabled && <Button variant="secondary" onClick={() => setImporting(true)} disabled={!list.data}><Icon name="list" size={18} /> Add from a list</Button>}
        <Button onClick={() => setAdding({ email: '', classId: '', error: '' })} disabled={!list.data}><Icon name="plus" size={18} /> Add student</Button>
      </>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={list.error} />
        <Card title={`Students (${students.length})`}>
          {students.length > 0 && (
            <div className="filters">
              <div className="f-search">
                <label className="sr-only" htmlFor="student-search">Search students</label>
                <input id="student-search" className="in" placeholder="Search name, email or class" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <label className="f-sel"><span>Class</span>
                <select className="in" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
                  <option value="all">All classes</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
          )}
          {shown.length === 0 ? (
            <Empty title={q || classFilter !== 'all' ? 'No matching students' : 'No students yet'}>{q || classFilter !== 'all' ? null : 'They appear here once they have signed up.'}</Empty>
          ) : (
            <div className="tw">
              <table className="table">
                <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Class</th><th scope="col">Joined</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {shown.map((s) => (
                    <tr key={s.uid}>
                      <td><strong>{s.name}</strong></td>
                      <td>{s.email}</td>
                      <td>{s.className || <span className="s">No class yet</span>}</td>
                      <td>{formatDate(s.joinedAt)}</td>
                      <td><div className="acts"><Button size="sm" variant="ghostDanger" onClick={() => setAsking({ student: s })} disabled={busy}>Remove</Button></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Invitations not yet accepted">
          {invites.length === 0 ? <Empty title="No open invitations" /> : (
            <div className="tw">
              <table className="table">
                <thead><tr><th scope="col">Email</th><th scope="col">Class</th><th scope="col">Invited</th><th scope="col">Email sent</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {invites.map((i) => (
                    <tr key={i.email}>
                      <td>{i.email}</td>
                      <td>{i.className || <span className="s">None</span>}</td>
                      <td>{formatDate(i.invitedAt)}</td>
                      <td>{i.emailed ? <Pill tone="ok">Sent</Pill> : <Pill tone="warn">Not sent</Pill>}</td>
                      <td>
                        <div className="acts">
                          <Button size="sm" variant="secondary" onClick={() => resend(i.email)} disabled={busy}>{i.emailed ? 'Send again' : 'Send email'}</Button>
                          <Button size="sm" variant="ghostDanger" onClick={() => setAsking({ email: i.email })} disabled={busy}>Withdraw</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {adding && (
        <Modal
          title="Add a student"
          onClose={() => setAdding(null)}
          footer={<><Button variant="secondary" onClick={() => setAdding(null)}>Close</Button><Button onClick={add} disabled={busy}>Add student</Button></>}
        >
          {adding.added && (
            <p role="status" style={{ margin: 0 }}>{adding.added.email} is added. {adding.added.emailed ? 'The invitation was emailed.' : 'No email was sent, so tell them yourself.'} You can add another one.</p>
          )}
          <p style={{ margin: 0 }}>They join when they sign up with this exact address. Someone who already has an account signs in and accepts.</p>
          <Field label="Email address" error={adding.error}>
            <input type="email" autoComplete="off" value={adding.email} onChange={(e) => setAdding((a) => ({ ...a, email: e.target.value, error: '' }))} onKeyDown={(e) => e.key === 'Enter' && !busy && add()} />
          </Field>
          <Field label="Class (optional)" hint={classes.length ? 'Without one, they join later with the class code.' : 'Your lecturers have not made a class yet. Students can join one later with its code.'}>
            <select value={adding.classId} onChange={(e) => setAdding((a) => ({ ...a, classId: e.target.value }))} disabled={!classes.length}>
              <option value="">No class yet</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </Modal>
      )}

      {importing && <StudentCsvImport classes={classes} onClose={() => setImporting(false)} onDone={() => list.reload()} />}

      {asking && (
        <Modal
          title={asking.student ? `Remove ${asking.student.name}?` : 'Withdraw this invitation?'}
          onClose={() => setAsking(null)}
          footer={<><Button variant="secondary" onClick={() => setAsking(null)}>Cancel</Button><Button variant="danger" onClick={confirm} disabled={busy}>{asking.student ? 'Remove student' : 'Withdraw'}</Button></>}
        >
          <p style={{ margin: 0 }}>{asking.student ? 'They leave your institution and their class. Their account and their work stay.' : `${asking.email} can no longer join with it. You can add them again later.`}</p>
        </Modal>
      )}
    </Page>
  );
}
