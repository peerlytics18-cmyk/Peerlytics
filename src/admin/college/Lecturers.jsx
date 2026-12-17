// College admin: invite lecturers by exact email address, give or take back seats, rename a
// lecturer, or delete their account (PEER-35). The backend checks the lecturer is in this college.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { emailMatchesDomain } from '../../utils/billing.js';
import { accountNameError, deleteAccountErrors, successorError, successorOptions } from '../adminLogic';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Meter, Modal, Page, Pill, SuccessorField, formatDate, useAction, useApi } from '../ui';
import { useCollegePlan } from './useCollegePlan';

export default function Lecturers({ user }) {
  const plan = useCollegePlan(user?.collegeId);
  const list = useApi(() => collegeApi.getCollegeLecturers(), []);
  const { busy, run } = useAction();
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [removing, setRemoving] = useState(null);
  const [withdrawing, setWithdrawing] = useState(null); // an invited address
  const [leaving, setLeaving] = useState(null); // { lecturer, successorId, error }: taken off the college
  const [editing, setEditing] = useState(null); // { lecturer, name, error }
  const [deleting, setDeleting] = useState(null); // { lecturer, reason, confirm, errors }

  if (plan.loading || list.loading) return <Loading />;

  const domain = plan.college?.emailDomain || '';
  const seats = plan.subscription?.seats || 0;
  const seatsUsed = list.data?.seatsUsed || 0;
  const lecturers = list.data?.lecturers || [];
  const invites = list.data?.invites || [];
  const covered = ['active', 'ending', 'grace'].includes(plan.state.status);
  const full = seatsUsed >= seats;

  const sendInvite = async () => {
    const value = email.trim().toLowerCase();
    if (!value.includes('@') || (domain && !emailMatchesDomain(value, domain))) {
      setEmailError(domain ? `Use an address ending in @${domain}.` : 'Enter an email address.');
      return;
    }
    const r = await run(() => collegeApi.inviteLecturer(value), `${value} is invited.`);
    if (r.ok) {
      setInviting(false);
      setEmail('');
      list.reload();
    }
  };

  const resend = async (address) => {
    const r = await run(() => collegeApi.resendInvite(address), `Invitation emailed to ${address} again.`);
    if (r.ok) list.reload();
  };

  const withdraw = async (address) => {
    const r = await run(() => collegeApi.withdrawInvite(address), `Invitation to ${address} withdrawn.`);
    if (!r.ok) return;
    setWithdrawing(null);
    list.reload();
  };

  const successors = (l) => successorOptions(lecturers, { uid: l.uid });

  const removeLecturer = async () => {
    const error = successorError(leaving.lecturer.mustHandOver, leaving.successorId);
    if (error) return setLeaving((d) => ({ ...d, error }));
    const r = await run(
      () => collegeApi.removeLecturer(leaving.lecturer.uid, { successorId: leaving.successorId || undefined }),
      `${leaving.lecturer.name} is no longer a lecturer here.`
    );
    if (r.ok) {
      setLeaving(null);
      list.reload();
    }
  };

  const assign = async (l) => {
    const r = await run(() => collegeApi.assignSeat(l.uid), `${l.name} has a seat.`);
    if (r.ok) list.reload();
  };

  const remove = async () => {
    const r = await run(() => collegeApi.removeSeat(removing.uid), `Seat taken back from ${removing.name}.`);
    if (r.ok) {
      setRemoving(null);
      list.reload();
    }
  };

  const saveEdit = async () => {
    const name = editing.name.trim();
    const error = accountNameError(name, editing.lecturer.name);
    if (error) return setEditing((d) => ({ ...d, error }));
    const r = await run(() => collegeApi.editLecturer(editing.lecturer.uid, { name }), `${name} is saved.`);
    if (r.ok) {
      setEditing(null);
      list.reload();
    }
  };

  const deleteAccount = async () => {
    const errors = deleteAccountErrors({ reason: deleting.reason, confirm: deleting.confirm, email: deleting.lecturer.email });
    const handOver = successorError(deleting.lecturer.mustHandOver, deleting.successorId);
    if (handOver) errors.successor = handOver;
    if (Object.keys(errors).length) return setDeleting((d) => ({ ...d, errors }));
    const r = await run(
      () => collegeApi.deleteLecturer(deleting.lecturer.uid, { reason: deleting.reason.trim(), successorId: deleting.successorId || undefined }),
      `${deleting.lecturer.name}’s account is deleted.`
    );
    if (r.ok) {
      setDeleting(null);
      list.reload();
    }
  };

  return (
    <Page
      title="Lecturers"
      intro="Only people you invite become lecturers. A seat lets a lecturer use your plan."
      actions={<Button onClick={() => { setInviting(true); setEmailError(''); }}>Invite lecturer</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={plan.error || list.error} />
        {!covered && (
          <Banner tone="warn" title="You have no active plan.">Seats can be given once a plan is active.</Banner>
        )}
        <Card>
          <div className="mrow"><span>Seats in use</span><span className="num">{seatsUsed} of {seats}</span></div>
          <Meter value={seatsUsed} max={seats} label="Seats in use" />
        </Card>

        <Card title="Lecturers">
          {lecturers.length === 0 ? (
            <Empty title="No lecturers yet">Invite lecturers with their official email address.</Empty>
          ) : (
            <div className="tw">
              <table className="table">
                <thead>
                  <tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col" className="r">Modules</th><th scope="col">Seat</th><th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {lecturers.map((l) => (
                    <tr key={l.uid}>
                      <td><strong>{l.name}</strong>{l.accountSince ? <span className="s">Account since {formatDate(l.accountSince)}</span> : null}</td>
                      <td>{l.email}</td>
                      <td className="r num">{l.courses}</td>
                      <td>{l.hasSeat ? <Pill tone="ok">Has seat</Pill> : <Pill tone="mute">No seat</Pill>}</td>
                      <td>
                        <div className="acts">
                          {l.hasSeat ? (
                            <Button size="sm" variant="ghostDanger" onClick={() => setRemoving(l)} disabled={busy}>Remove seat</Button>
                          ) : (
                            <Button size="sm" onClick={() => assign(l)} disabled={busy || !covered || full} title={full ? 'All seats are in use' : undefined}>
                              Assign seat
                            </Button>
                          )}
                          <Button size="sm" variant="secondary" onClick={() => setEditing({ lecturer: l, name: l.name || '', error: '' })} disabled={busy}>Edit</Button>
                          <Button size="sm" variant="ghostDanger" onClick={() => setLeaving({ lecturer: l, successorId: '', error: '' })} disabled={busy}>Remove</Button>
                          <Button size="sm" variant="ghostDanger" onClick={() => setDeleting({ lecturer: l, reason: '', confirm: '', successorId: '', errors: {} })} disabled={busy}>Delete account</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Invitations not yet accepted">
          {invites.length === 0 ? (
            <Empty title="No open invitations" />
          ) : (
            <div className="tw">
              <table className="table">
                <thead><tr><th scope="col">Email</th><th scope="col">Invited</th><th scope="col">Email sent</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {invites.map((i) => (
                    <tr key={i.email}>
                      <td>{i.email}</td>
                      <td>{formatDate(i.invitedAt)}</td>
                      <td>{i.emailed ? <Pill tone="ok">Sent</Pill> : <Pill tone="warn">Not sent</Pill>}{i.emailedAt ? <span className="s">Last sent {formatDate(i.emailedAt)}</span> : null}</td>
                      <td>
                        <div className="acts">
                          <Button size="sm" variant="secondary" onClick={() => resend(i.email)} disabled={busy}>{i.emailed ? 'Send again' : 'Send email'}</Button>
                          <Button size="sm" variant="ghostDanger" onClick={() => setWithdrawing(i.email)} disabled={busy}>Withdraw</Button>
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

      {inviting && (
        <Modal
          title="Invite a lecturer"
          onClose={() => setInviting(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setInviting(false)}>Cancel</Button>
              <Button onClick={sendInvite} disabled={busy}>Send invitation</Button>
            </>
          }
        >
          <p style={{ margin: '0 0 12px' }}>They become a lecturer when they sign up or sign in with this exact address.</p>
          <Field label="Official email address" hint={domain ? `Must end in @${domain}.` : undefined} error={emailError}>
            <input type="email" autoComplete="off" value={email} onChange={(e) => { setEmail(e.target.value); setEmailError(''); }} onKeyDown={(e) => e.key === 'Enter' && sendInvite()} />
          </Field>
        </Modal>
      )}

      {leaving && (
        <Modal
          title={`Remove ${leaving.lecturer.name} as a lecturer?`}
          onClose={() => setLeaving(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setLeaving(null)}>Cancel</Button>
              <Button variant="danger" onClick={removeLecturer} disabled={busy}>Remove lecturer</Button>
            </>
          }
        >
          <p>They lose their seat and go back to a free account. They must sign in again. Nothing they or their students made is deleted.</p>
          <SuccessorField
            options={successors(leaving.lecturer)}
            value={leaving.successorId}
            required={leaving.lecturer.mustHandOver}
            error={leaving.error}
            onChange={(successorId) => setLeaving((d) => ({ ...d, successorId, error: '' }))}
          />
        </Modal>
      )}

      {editing && (
        <Modal
          title={`Edit ${editing.lecturer.name}`}
          onClose={() => setEditing(null)}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={saveEdit} disabled={busy}>Save</Button></>}
        >
          <Field label="Name" error={editing.error}>
            <input maxLength={100} value={editing.name} onChange={(e) => setEditing((d) => ({ ...d, name: e.target.value, error: '' }))} />
          </Field>
        </Modal>
      )}

      {deleting && (
        <Modal
          title={`Delete ${deleting.lecturer.name}’s account?`}
          onClose={() => setDeleting(null)}
          footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="danger" onClick={deleteAccount} disabled={busy}>Delete account</Button></>}
        >
          <Banner tone="warn" title="This can’t be undone.">
            They can no longer sign in, and their seat becomes free. To keep the account as a free one, use Remove instead. Work already handed in is kept.
          </Banner>
          <SuccessorField
            options={successors(deleting.lecturer)}
            value={deleting.successorId}
            required={deleting.lecturer.mustHandOver}
            error={deleting.errors.successor}
            onChange={(successorId) => setDeleting((d) => ({ ...d, successorId, errors: { ...d.errors, successor: '' } }))}
          />
          <Field label="Reason (written to the audit log)" error={deleting.errors.reason}>
            <textarea value={deleting.reason} onChange={(e) => setDeleting((d) => ({ ...d, reason: e.target.value }))} />
          </Field>
          <Field label={`Type ${deleting.lecturer.email} to confirm`} error={deleting.errors.confirm}>
            <input autoComplete="off" value={deleting.confirm} onChange={(e) => setDeleting((d) => ({ ...d, confirm: e.target.value }))} />
          </Field>
        </Modal>
      )}

      {withdrawing && (
        <Modal
          title="Withdraw this invitation?"
          onClose={() => setWithdrawing(null)}
          footer={<><Button variant="secondary" onClick={() => setWithdrawing(null)}>Cancel</Button><Button variant="danger" onClick={() => withdraw(withdrawing)} disabled={busy}>Withdraw</Button></>}
        >
          <p style={{ margin: 0 }}>{withdrawing} can no longer join as a lecturer. You can invite them again later.</p>
        </Modal>
      )}

      {removing && (
        <Modal
          title={`Remove ${removing.name}'s seat?`}
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button>
              <Button variant="danger" onClick={remove} disabled={busy}>Remove seat</Button>
            </>
          }
        >
          <p>The seat becomes free for another lecturer. Their courses and students are not changed.</p>
        </Modal>
      )}
    </Page>
  );
}
