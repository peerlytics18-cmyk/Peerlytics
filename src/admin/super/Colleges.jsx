// Super admin: colleges, universities and schools, and the admins who run them. PEER-36: edit an
// institution's name, type and domain, or remove one nothing depends on any more (the backend
// refuses while it has a running, upcoming or suspended subscription, an unpaid invoice, lecturers,
// classes or workspaces). PEER-73: the Subscription column shows its current semester subscription.
import React, { useState } from 'react';
import { billingApi } from '../../api';
import { getAllLecturers, getUsersByIds, subscribeColleges, subscribePendingRequests, subscribeSubscriptions } from '../../firebase/firestoreService';
import { INSTITUTION_TYPES, emailMatchesDomain, normalizeDomain, toMillis } from '../../utils/billing.js';
import { collegeFormErrors, reasonError } from '../adminLogic';
import { STATUS_PILL, currentSubscription } from '../billingLogic';
import Icon from '../icons';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, formatDate, useAction, useApi, useLive } from '../ui';

const typeLabel = (type) => ({ college: 'College', university: 'University', school: 'School' })[type] || 'College';

export default function Colleges() {
  const colleges = useLive((cb) => subscribeColleges(cb), []);
  const subs = useLive((cb) => subscribeSubscriptions(cb), []);
  const requests = useLive((cb) => subscribePendingRequests(cb), []);
  // PEER-56: only the lecturers (for the counts) and the admins (for their names), read once,
  // instead of every account live.
  const adminKey = (colleges.data || []).flatMap((c) => c.adminUids || []).sort().join(',');
  const people = useApi(async () => {
    const [lecturers, admins] = await Promise.all([getAllLecturers(), getUsersByIds(adminKey ? adminKey.split(',') : [])]);
    return { lecturers, admins };
  }, [adminKey]);
  const { busy, run } = useAction();
  const [reviewing, setReviewing] = useState(null); // { request, approve, reason }
  const [adding, setAdding] = useState(null);
  const [appointing, setAppointing] = useState(null); // { college, email, reason }
  const [errors, setErrors] = useState({});
  const [editing, setEditing] = useState(null); // { college, name, type, emailDomain, reason }
  const [removing, setRemoving] = useState(null); // { college, reason, confirm }

  if (colleges.loading) return <Loading />;

  const names = new Map(Object.entries(people.data?.admins || {}).map(([id, u]) => [id, u.name || u.email]));
  const subsOf = new Map();
  for (const s of subs.data || []) if (s.kind === 'semester') subsOf.set(s.collegeId, [...(subsOf.get(s.collegeId) || []), s]);
  const currentOf = (collegeId) => currentSubscription(subsOf.get(collegeId) || []);
  const rows = [...(colleges.data || [])].sort((a, b) => a.name.localeCompare(b.name));

  const add = async () => {
    const e = collegeFormErrors(adding);
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(() => billingApi.addCollege({ name: adding.name.trim(), type: adding.type, emailDomain: normalizeDomain(adding.emailDomain) }), `${adding.name.trim()} added.`);
    if (r.ok) setAdding(null);
  };

  const appoint = async () => {
    const e = {};
    const email = appointing.email.trim().toLowerCase();
    if (!email.includes('@')) e.email = 'Enter their email address.';
    else if (appointing.college.emailDomain && !emailMatchesDomain(email, appointing.college.emailDomain)) e.email = `Use an address ending in @${appointing.college.emailDomain}.`;
    const rErr = reasonError(appointing.reason);
    if (rErr) e.reason = rErr;
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(
      () => billingApi.appointCollegeAdmin(appointing.college.id, { email, reason: appointing.reason.trim() }),
      `${email} is now an admin. They must sign in again.`
    );
    if (r.ok) setAppointing(null);
  };

  const lecturersOf = (collegeId) => (people.data?.lecturers || []).filter((u) => u.collegeId === collegeId).length;

  const saveEdit = async () => {
    const e = collegeFormErrors(editing);
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = { name: editing.name.trim(), type: editing.type, emailDomain: normalizeDomain(editing.emailDomain), reason: editing.reason.trim() };
    const r = await run(() => billingApi.editCollege(editing.college.id, body), `${body.name} is saved.`);
    if (r.ok) setEditing(null);
  };

  const remove = async () => {
    const e = {};
    const rErr = reasonError(removing.reason);
    if (rErr) e.reason = rErr;
    if (removing.confirm.trim() !== removing.college.name) e.confirm = 'Type the name exactly as shown.';
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(() => billingApi.removeCollege(removing.college.id, { reason: removing.reason.trim() }), `${removing.college.name} is removed.`);
    if (r.ok) setRemoving(null);
  };

  const review = async () => {
    const { request, approve, reason } = reviewing;
    const rErr = approve ? '' : reasonError(reason);
    setErrors({ reason: rErr });
    if (rErr) return;
    const r = await run(
      () => (approve ? billingApi.approveCollegeRequest(request.id) : billingApi.rejectCollegeRequest(request.id, reason.trim())),
      approve ? `${request.name} is registered. ${request.email} must sign in again.` : 'Refused. They can see your reason.'
    );
    if (r.ok) setReviewing(null);
  };

  return (
    <Page
      title="Institutions"
      intro="Colleges, universities and schools. Each one's admin invites its lecturers or teachers by email address."
      actions={<Button onClick={() => { setAdding({ name: '', type: 'college', emailDomain: '' }); setErrors({}); }}><Icon name="plus" size={18} /> Add institution</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={colleges.error || requests.error} />
        {requests.data?.length > 0 && (
          <Card title="Waiting for your approval">
            <div className="stack">
              {[...requests.data].sort((a, b) => toMillis(a.requestedAt) - toMillis(b.requestedAt)).map((r) => (
                <div key={r.id} className="row between" style={{ flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <strong>{r.name}</strong> <Pill tone="info">{typeLabel(r.type)}</Pill>
                    <div className="hint">{r.position} · {r.email}{r.emailDomain ? ` · @${r.emailDomain}` : ''} · sent {formatDate(toMillis(r.requestedAt))}</div>
                    <div className="hint num">{r.lecturers} lecturers or teachers · {r.students} students</div>
                    {r.note && <div className="hint">“{r.note}”</div>}
                  </div>
                  <div className="acts">
                    <Button size="sm" variant="secondary" onClick={() => { setReviewing({ request: r, approve: false, reason: '' }); setErrors({}); }}>Refuse</Button>
                    <Button size="sm" onClick={() => { setReviewing({ request: r, approve: true }); setErrors({}); }}>Approve</Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
        <Card>
          {rows.length === 0 ? (
            <Empty title="No institutions yet">Add one, then appoint its admin.</Empty>
          ) : (
            <div className="tw">
              <table className="table">
                <thead>
                  <tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Email domain</th><th scope="col">Admins</th><th scope="col">Subscription</th><th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const current = currentOf(c.id);
                    const pill = STATUS_PILL[current?.state.status || 'none'] || STATUS_PILL.none;
                    const admins = (c.adminUids || []).map((uid) => names.get(uid) || uid);
                    return (
                      <tr key={c.id}>
                        <td><strong>{c.name}</strong></td>
                        <td>{typeLabel(c.type)}</td>
                        <td className="mono">{c.emailDomain ? `@${c.emailDomain}` : <span className="s">None</span>}</td>
                        <td>{admins.length ? admins.join(', ') : <span className="s">None yet</span>}</td>
                        <td><Pill tone={pill.tone}>{pill.label}</Pill>{current?.plan?.name && <span className="s">{current.plan.name}</span>}</td>
                        <td>
                          <div className="acts">
                            <Button size="sm" variant="secondary" onClick={() => { setAppointing({ college: c, email: '', reason: '' }); setErrors({}); }}>Appoint admin</Button>
                            <Button size="sm" variant="secondary" onClick={() => { setEditing({ college: c, name: c.name || '', type: c.type || 'college', emailDomain: c.emailDomain || '', reason: '' }); setErrors({}); }}>Edit</Button>
                            <Button size="sm" variant="ghostDanger" onClick={() => { setRemoving({ college: c, reason: '', confirm: '' }); setErrors({}); }}>Remove</Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {reviewing && (
        <Modal
          title={`${reviewing.approve ? 'Approve' : 'Refuse'} ${reviewing.request.name}`}
          onClose={() => setReviewing(null)}
          footer={<><Button variant="secondary" onClick={() => setReviewing(null)}>Cancel</Button><Button onClick={review} disabled={busy}>{reviewing.approve ? 'Approve' : 'Refuse'}</Button></>}
        >
          {reviewing.approve ? (
            <>
              <p style={{ margin: 0 }}>{reviewing.request.email} becomes its admin. AI checks start only once you issue a semester subscription and its invoice is paid.</p>
              {reviewing.request.emailDomain && !emailMatchesDomain(reviewing.request.email, reviewing.request.emailDomain) && (
                <Banner tone="warn" title={`This address is not at @${reviewing.request.emailDomain}.`}>Check with the institution that this person speaks for it.</Banner>
              )}
            </>
          ) : (
            <Field label="Reason (they see it)" error={errors.reason}>
              <textarea value={reviewing.reason} onChange={(e) => setReviewing((a) => ({ ...a, reason: e.target.value }))} />
            </Field>
          )}
        </Modal>
      )}

      {adding && (
        <Modal
          title="Add an institution"
          onClose={() => setAdding(null)}
          footer={<><Button variant="secondary" onClick={() => setAdding(null)}>Cancel</Button><Button onClick={add} disabled={busy}>Add institution</Button></>}
        >
          <Field label="Type">
            <select value={adding.type} onChange={(e) => setAdding((a) => ({ ...a, type: e.target.value }))}>
              {INSTITUTION_TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
            </select>
          </Field>
          <Field label="Name" error={errors.name}>
            <input value={adding.name} onChange={(e) => setAdding((a) => ({ ...a, name: e.target.value }))} />
          </Field>
          <Field label="Email domain (optional)" hint="For example college.edu.bt. Leave it empty if it has no domain of its own." error={errors.emailDomain}>
            <input className="in mono" value={adding.emailDomain} onChange={(e) => setAdding((a) => ({ ...a, emailDomain: e.target.value }))} />
          </Field>
        </Modal>
      )}

      {editing && (
        <Modal
          title={`Edit ${editing.college.name}`}
          onClose={() => setEditing(null)}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={saveEdit} disabled={busy}>Save</Button></>}
        >
          <Field label="Type">
            <select value={editing.type} onChange={(e) => setEditing((a) => ({ ...a, type: e.target.value }))}>
              {INSTITUTION_TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
            </select>
          </Field>
          <Field label="Name" error={errors.name}>
            <input value={editing.name} onChange={(e) => setEditing((a) => ({ ...a, name: e.target.value }))} />
          </Field>
          <Field label="Email domain (optional)" hint="Invitations to lecturers must end in this domain. People who already joined keep their accounts." error={errors.emailDomain}>
            <input className="in mono" value={editing.emailDomain} onChange={(e) => setEditing((a) => ({ ...a, emailDomain: e.target.value }))} />
          </Field>
          <Field label="Reason (optional, written to the audit log)">
            <textarea value={editing.reason} onChange={(e) => setEditing((a) => ({ ...a, reason: e.target.value }))} />
          </Field>
        </Modal>
      )}

      {removing && (() => {
        const running = (subsOf.get(removing.college.id) || []).some((sub) => ['running', 'ending', 'scheduled', 'suspended'].includes(currentSubscription([sub]).state.status));
        const lecturers = lecturersOf(removing.college.id);
        const blocked = running || lecturers > 0;
        return (
          <Modal
            title={`Remove ${removing.college.name}?`}
            onClose={() => setRemoving(null)}
            footer={<><Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" onClick={remove} disabled={busy || blocked}>Remove institution</Button></>}
          >
            {blocked ? (
              <Banner tone="warn" title="It can't be removed yet.">
                {running ? 'It has a running, upcoming or suspended subscription: cancel or let it end first. ' : ''}
                {lecturers > 0 ? `It has ${lecturers} lecturer${lecturers === 1 ? '' : 's'}: change their role in Users first.` : ''}
              </Banner>
            ) : (
              <Banner tone="warn" title="This can't be undone.">
                Its admins become free accounts and are signed out. Its open invitations and email domain are deleted. Subscriptions, invoices and the audit log are kept as records. An unpaid invoice, classes or workspaces still at the institution stop the removal.
              </Banner>
            )}
            <Field label="Reason (written to the audit log)" error={errors.reason}>
              <textarea value={removing.reason} onChange={(e) => setRemoving((a) => ({ ...a, reason: e.target.value }))} disabled={blocked} />
            </Field>
            <Field label={`Type ${removing.college.name} to confirm`} error={errors.confirm}>
              <input autoComplete="off" value={removing.confirm} onChange={(e) => setRemoving((a) => ({ ...a, confirm: e.target.value }))} disabled={blocked} />
            </Field>
          </Modal>
        );
      })()}

      {appointing && (
        <Modal
          title={`Appoint an admin for ${appointing.college.name}`}
          onClose={() => setAppointing(null)}
          footer={<><Button variant="secondary" onClick={() => setAppointing(null)}>Cancel</Button><Button onClick={appoint} disabled={busy}>Appoint</Button></>}
        >
          <p style={{ margin: 0 }}>The person must already have a Peerlytics account. The admin sees the subscription, invoices and usage but never student documents or grades.</p>
          <Field label="Their email address" hint={appointing.college.emailDomain ? `Must end in @${appointing.college.emailDomain}.` : undefined} error={errors.email}>
            <input type="email" value={appointing.email} onChange={(e) => setAppointing((a) => ({ ...a, email: e.target.value }))} />
          </Field>
          <Field label="Reason (written to the audit log)" error={errors.reason}>
            <textarea value={appointing.reason} onChange={(e) => setAppointing((a) => ({ ...a, reason: e.target.value }))} />
          </Field>
        </Modal>
      )}
    </Page>
  );
}
