// Super admin: every account. Change a role (with a reason), suspend or reactivate, rename, or
// delete an account (PEER-35). A super admin can't be changed here, and nobody can be made a super
// admin here (backend/src/auth/set-role.js). Lecturers and college admins need a college.
import React, { useState } from 'react';
import Icon from '../icons';
import { downloadCsv } from '../csv';
import { billingApi } from '../../api';
import { getAllUsers, subscribeColleges } from '../../firebase/firestoreService';
import { useUserDirectory } from './useUserDirectory';
import { ROLES_WITH_COLLEGE, USER_CSV_COLUMNS, accountNameError, deleteAccountErrors, reasonError, successorOptions, roleChangeErrors, userCsvRows, userRows } from '../adminLogic';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, SuccessorField, useAction, useLive } from '../ui';

const ROLE_LABEL = { student: 'Student', lecturer: 'Lecturer', collegeAdmin: 'Institution admin', superAdmin: 'Super admin' };
const ASSIGNABLE = ['student', 'lecturer', 'collegeAdmin'];
// PEER-41: a lecturer who stops teaching at their college hands over their classes and modules.
const leavesTeaching = (c) => c.row.role === 'lecturer' && Boolean(c.row.collegeId) && (c.role !== 'lecturer' || c.collegeId !== c.row.collegeId);

export default function Users({ user }) {
  const colleges = useLive((cb) => subscribeColleges(cb), []);
  const { busy, run } = useAction();
  const [search, setSearch] = useState('');
  const [changing, setChanging] = useState(null); // { row, role, collegeId, reason }
  const [suspending, setSuspending] = useState(null); // { row, reason }
  const [editing, setEditing] = useState(null); // { row, name }
  const [deleting, setDeleting] = useState(null); // { row, reason, confirm }
  const [resetting, setResetting] = useState(null); // { row, reason }: two-step sign-in (PEER-45)
  const [errors, setErrors] = useState({});
  const [filters, setFilters] = useState({ role: 'all', collegeId: 'all', status: 'all' });
  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  // PEER-56: accounts in pages of 100 (useUserDirectory), not every account live.
  const dir = useUserDirectory({ search, collegeId: filters.collegeId });

  if (dir.loading) return <Loading />;
  const rows = userRows(dir.list, colleges.data || [], search, filters);
  const total = dir.total ?? dir.loaded;
  const lecturerRows = userRows(dir.lecturers, colleges.data || []);
  // CSV: every account that matches, read once when asked (not only the loaded ones).
  const exportCsv = async () => {
    const r = await run(async () => downloadCsv('peerlytics-users', userCsvRows(userRows(await getAllUsers(), colleges.data || [], search, filters)), USER_CSV_COLUMNS));
    return r;
  };
  const filtered = Boolean(search.trim()) || Object.values(filters).some((v) => v !== 'all');

  const saveRole = async () => {
    const e = roleChangeErrors(changing);
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(
      () =>
        billingApi.setUserRole(changing.row.uid, changing.role, {
          collegeId: ROLES_WITH_COLLEGE.has(changing.role) ? changing.collegeId : null,
          reason: changing.reason.trim(),
          successorId: leavesTeaching(changing) ? changing.successorId || undefined : undefined,
        }),
      `${changing.row.name} is now a ${ROLE_LABEL[changing.role].toLowerCase()}. They must sign in again.`
    );
    if (r.ok) { dir.refresh(changing.row.uid); setChanging(null); }
  };

  const saveSuspension = async () => {
    const rErr = reasonError(suspending.reason);
    setErrors({ reason: rErr });
    if (rErr) return;
    const suspended = !suspending.row.suspended;
    const r = await run(
      () => billingApi.setUserSuspended(suspending.row.uid, { suspended, reason: suspending.reason.trim() }),
      suspended ? `${suspending.row.name} is suspended.` : `${suspending.row.name} is active again.`
    );
    if (r.ok) { dir.refresh(suspending.row.uid); setSuspending(null); }
  };

  const saveEdit = async () => {
    const name = editing.name.trim();
    const nameErr = accountNameError(name, editing.row.name);
    const e = nameErr ? { name: nameErr } : {};
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(() => billingApi.editUser(editing.row.uid, { name }), `${name} is saved.`);
    if (r.ok) { dir.refresh(editing.row.uid); setEditing(null); }
  };

  const saveReset = async () => {
    const rErr = reasonError(resetting.reason);
    setErrors({ reason: rErr });
    if (rErr) return;
    const r = await run(
      () => billingApi.resetTwoStep(resetting.row.uid, { reason: resetting.reason.trim() }),
      `${resetting.row.name} can sign in with the password alone.`
    );
    if (r.ok) { dir.refresh(resetting.row.uid); setResetting(null); }
  };

  const saveDelete = async () => {
    const e = deleteAccountErrors({ reason: deleting.reason, confirm: deleting.confirm, email: deleting.row.email });
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(
      () => billingApi.deleteUser(deleting.row.uid, { reason: deleting.reason.trim(), successorId: deleting.successorId || undefined }),
      `${deleting.row.name}’s account is deleted.`
    );
    if (r.ok) { dir.refresh(deleting.row.uid); setDeleting(null); }
  };

  return (
    <Page
      title="Users"
      actions={<Button variant="secondary" onClick={exportCsv} disabled={busy || total === 0}><Icon name="download" size={18} /> Export CSV</Button>}
      intro="Every Peerlytics account. Role changes, suspensions, renames and deletions are written to the audit log.">
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={dir.error} />
        <Card>
          <div className="filters" role="group" aria-label="Filter users">
            <div className="f-search">
              <label className="sr-only" htmlFor="user-search">Search by name or email</label>
              <input id="user-search" className="in" placeholder="Search by name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <label className="f-sel">
              <span>Role</span>
              <select className="in" value={filters.role} onChange={setFilter('role')}>
                <option value="all">All roles</option>
                {Object.entries(ROLE_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                <option value="none">Not chosen yet</option>
              </select>
            </label>
            <label className="f-sel">
              <span>Institution</span>
              <select className="in" value={filters.collegeId} onChange={setFilter('collegeId')}>
                <option value="all">All institutions</option>
                {(colleges.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value="none">No institution</option>
              </select>
            </label>
            <label className="f-sel">
              <span>Status</span>
              <select className="in" value={filters.status} onChange={setFilter('status')}>
                <option value="all">Any status</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </label>
            {filtered && (
              <Button size="sm" variant="secondary" onClick={() => { setSearch(''); setFilters({ role: 'all', collegeId: 'all', status: 'all' }); }}>Clear</Button>
            )}
          </div>
          <p className="hint" aria-live="polite" style={{ margin: '0 0 8px' }}>
            {rows.length} shown of {total} accounts{dir.canLoadMore ? '. Search looks through all of them.' : ''}
          </p>
          {rows.length === 0 ? (
            <Empty title={filtered ? 'No matching users' : 'No users yet'} />
          ) : (
            <div className="tw">
              <table className="table">
                <thead>
                  <tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Institution</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const locked = r.role === 'superAdmin' || r.uid === user?.uid;
                    return (
                      <tr key={r.uid}>
                        <td><strong>{r.name}</strong><span className="s">{r.email}</span></td>
                        <td>{r.role ? ROLE_LABEL[r.role] || r.role : <span className="s">Not chosen</span>}</td>
                        <td>{r.college}</td>
                        <td>{r.suspended ? <Pill tone="bad">Suspended</Pill> : <Pill tone="ok">Active</Pill>}</td>
                        <td>
                          <div className="acts">
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={locked || busy}
                              title={locked ? 'Super admins can’t be changed here' : undefined}
                              onClick={() => { setChanging({ row: r, role: ASSIGNABLE.includes(r.role) ? r.role : 'student', collegeId: r.collegeId || '', reason: '', successorId: '' }); setErrors({}); }}
                            >
                              Change role
                            </Button>
                            <Button
                              size="sm"
                              variant={r.suspended ? 'secondary' : 'ghostDanger'}
                              disabled={locked || busy}
                              onClick={() => { setSuspending({ row: r, reason: '' }); setErrors({}); }}
                            >
                              {r.suspended ? 'Reactivate' : 'Suspend'}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={locked || busy}
                              onClick={() => { setEditing({ row: r, name: r.name || '' }); setErrors({}); }}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghostDanger"
                              disabled={locked || busy}
                              onClick={() => { setDeleting({ row: r, reason: '', confirm: '', successorId: '' }); setErrors({}); }}
                            >
                              Delete
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {dir.canLoadMore && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
              <Button variant="secondary" onClick={dir.loadMore} disabled={dir.loadingMore}>{dir.loadingMore ? 'Loading…' : 'Load 100 more'}</Button>
            </div>
          )}
        </Card>
      </div>

      {changing && (
        <Modal
          title={`Change ${changing.row.name}'s role`}
          onClose={() => setChanging(null)}
          footer={<><Button variant="secondary" onClick={() => setChanging(null)}>Cancel</Button><Button onClick={saveRole} disabled={busy}>Change role</Button></>}
        >
          <Field label="New role" error={errors.role}>
            <select value={changing.role} onChange={(e) => setChanging((c) => ({ ...c, role: e.target.value }))}>
              {ASSIGNABLE.map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
              <option value="superAdmin" disabled>Super admin (not from this screen)</option>
            </select>
          </Field>
          {ROLES_WITH_COLLEGE.has(changing.role) && (
            <Field label="College" error={errors.collegeId}>
              <select value={changing.collegeId} onChange={(e) => setChanging((c) => ({ ...c, collegeId: e.target.value }))}>
                <option value="">Choose an institution</option>
                {(colleges.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          )}
          {leavesTeaching(changing) && (
            // PEER-41: the server refuses (HAND_OVER_REQUIRED) when they own classes or modules.
            <SuccessorField
              options={successorOptions(lecturerRows, { uid: changing.row.uid, collegeId: changing.row.collegeId })}
              value={changing.successorId}
              required={false}
              onChange={(successorId) => setChanging((c) => ({ ...c, successorId }))}
            />
          )}
          <Field label="Reason (written to the audit log)" error={errors.reason}>
            <textarea value={changing.reason} onChange={(e) => setChanging((c) => ({ ...c, reason: e.target.value }))} />
          </Field>
          <Banner tone="info" title="They are signed out everywhere.">The new role applies the next time they sign in.</Banner>
        </Modal>
      )}

      {editing && (
        <Modal
          title={`Edit ${editing.row.name}`}
          onClose={() => setEditing(null)}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={saveEdit} disabled={busy}>Save</Button></>}
        >
          <Field label="Name" error={errors.name}>
            <input maxLength={100} value={editing.name} onChange={(e) => setEditing((d) => ({ ...d, name: e.target.value }))} />
          </Field>
          <p className="s" style={{ margin: 0 }}>Email: {editing.row.email}. To change the role or college, use Change role.</p>
          <div style={{ marginTop: 12 }}>
            <Button variant="secondary" size="sm" onClick={() => { setResetting({ row: editing.row, reason: '' }); setEditing(null); setErrors({}); }}>Lost their phone? Reset two-step sign-in</Button>
          </div>
        </Modal>
      )}

      {resetting && (
        <Modal
          title={`Reset two-step sign-in for ${resetting.row.name}?`}
          onClose={() => setResetting(null)}
          footer={<><Button variant="secondary" onClick={() => setResetting(null)}>Cancel</Button><Button variant="danger" onClick={saveReset} disabled={busy}>Reset</Button></>}
        >
          <Banner tone="warn" title="Make sure it is really them.">
            Their password alone will be enough to sign in until they set it up again. They are signed out everywhere.
          </Banner>
          <Field label="Reason (written to the audit log)" error={errors.reason}>
            <textarea value={resetting.reason} onChange={(e) => setResetting((d) => ({ ...d, reason: e.target.value }))} />
          </Field>
        </Modal>
      )}

      {deleting && (
        <Modal
          title={`Delete ${deleting.row.name}’s account?`}
          onClose={() => setDeleting(null)}
          footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="danger" onClick={saveDelete} disabled={busy}>Delete account</Button></>}
        >
          <Banner tone="warn" title="This can’t be undone.">
            They can no longer sign in, and they are taken out of their workspaces and their college’s seat. Work already handed in for an assignment is kept.
          </Banner>
          {deleting.row.role === 'lecturer' && (
            // PEER-41: the server refuses (HAND_OVER_REQUIRED) when they own classes or modules.
            <SuccessorField
              options={successorOptions(lecturerRows, { uid: deleting.row.uid, collegeId: deleting.row.collegeId })}
              value={deleting.successorId}
              required={false}
              onChange={(successorId) => setDeleting((d) => ({ ...d, successorId }))}
            />
          )}
          <Field label="Reason (written to the audit log)" error={errors.reason}>
            <textarea value={deleting.reason} onChange={(e) => setDeleting((d) => ({ ...d, reason: e.target.value }))} />
          </Field>
          <Field label={`Type ${deleting.row.email} to confirm`} error={errors.confirm}>
            <input autoComplete="off" value={deleting.confirm} onChange={(e) => setDeleting((d) => ({ ...d, confirm: e.target.value }))} />
          </Field>
        </Modal>
      )}

      {suspending && (
        <Modal
          title={suspending.row.suspended ? `Reactivate ${suspending.row.name}?` : `Suspend ${suspending.row.name}?`}
          onClose={() => setSuspending(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setSuspending(null)}>Cancel</Button>
              <Button variant={suspending.row.suspended ? 'primary' : 'danger'} onClick={saveSuspension} disabled={busy}>
                {suspending.row.suspended ? 'Reactivate' : 'Suspend'}
              </Button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            {suspending.row.suspended ? 'They can sign in again.' : 'They are signed out and can’t sign in until reactivated. Their work is kept.'}
          </p>
          <Field label="Reason (written to the audit log)" error={errors.reason}>
            <textarea value={suspending.reason} onChange={(e) => setSuspending((s) => ({ ...s, reason: e.target.value }))} />
          </Field>
        </Modal>
      )}
    </Page>
  );
}
