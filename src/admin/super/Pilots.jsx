// Super admin: pilot testing (PEER-52). Start a free institution by inviting its admin, see who is in
// it, and remove it with every account and piece of work under it. Payments made while testing can be
// deleted here too, so Reports starts from zero. The backend does all of it (billing/pilots.js).
import React, { useState } from 'react';
import { billingApi } from '../../api';
import { INSTITUTION_TYPES } from '../../utils/billing.js';
import { reasonError } from '../adminLogic';
import { NEW_PILOT, pilotFormErrors, pilotPayload } from '../billingLogic';
import Icon from '../icons';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, formatDate, useAction, useApi } from '../ui';

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const TYPE_LABEL = { college: 'College', university: 'University', school: 'School' };

function People({ title, list }) {
  return (
    <div>
      <h3 style={{ margin: '0 0 4px', fontSize: 13 }}>{title} ({list.length})</h3>
      {list.length === 0 ? <span className="hint">None yet</span> : (
        <ul className="plain">{list.map((p) => <li key={p.uid}>{p.name}{p.email && p.email !== p.name ? <span className="s">{p.email}</span> : null}</li>)}</ul>
      )}
    </div>
  );
}

/** "A pool of 150,000 words" for the pilot form, or nothing while the numbers are not whole. */
function wordsHint(f) {
  const [seats, per] = [Number(f.seats), Number(f.wordsPerStudent)];
  if (!Number.isInteger(seats) || !Number.isInteger(per) || seats < 1 || per < 0) return 'Each check counts the words sent to both AI services.';
  return `A pool of ${(seats * per).toLocaleString('en-IN')} words for the pilot. Each check counts the words sent to both AI services.`;
}

function statusOf(p, now) {
  if (p.stopped) return <Pill tone="bad">Stopped</Pill>;
  return p.endsAt > now ? <Pill tone="ok">Running until {formatDate(p.endsAt)}</Pill> : <Pill tone="warn">Ended {formatDate(p.endsAt)}</Pill>;
}

export default function Pilots() {
  const list = useApi(() => billingApi.getPilots(), []);
  const { busy, run } = useAction();
  const [adding, setAdding] = useState(null); // the form
  const [removing, setRemoving] = useState(null); // { pilot, reason, confirm, everyone }
  const [errors, setErrors] = useState({});

  if (list.loading && !list.data) return <Loading />;
  const pilots = list.data?.pilots || [];
  const set = (setter) => (key) => (e) => setter((f) => ({ ...f, [key]: e.target.value }));
  const field = set(setAdding);

  const add = async () => {
    const e = pilotFormErrors(adding);
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = pilotPayload(adding);
    const r = await run(() => billingApi.startPilot(body));
    if (!r.ok) return;
    setAdding({ done: true, email: body.email, emailed: r.result.emailed });
    list.reload();
  };

  const remove = async () => {
    const e = {};
    if (reasonError(removing.reason)) e.reason = reasonError(removing.reason);
    if (removing.confirm.trim() !== removing.pilot.name) e.confirm = 'Type the name exactly as shown.';
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(() => billingApi.removePilot(removing.pilot.id, { reason: removing.reason.trim(), everyone: removing.everyone }), `${removing.pilot.name} is removed with everything in it.`);
    // Also after a failure: part of it may be gone already.
    list.reload();
    if (!r.ok) return;
    setRemoving(null);
  };

  return (
    <Page
      title="Pilot testing"
      intro="Try Peerlytics with a real institution for free. Its admin adds lecturers and students, and everything works as on a semester subscription, with a free pool of AI-check words."
      actions={<Button onClick={() => { setAdding(NEW_PILOT); setErrors({}); }}><Icon name="plus" size={18} /> Start a pilot</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={list.error} />
        {pilots.length === 0 && !list.error && (
          <Card><Empty title="No pilots">Start one by inviting the person who will be the institution’s admin.</Empty></Card>
        )}
        {pilots.map((p) => {
          const waiting = p.invited.filter((i) => i.role === 'collegeAdmin');
          const others = p.invited.length - waiting.length;
          return (
            <Card key={p.id} title={p.name} actions={<Button size="sm" variant="ghostDanger" onClick={() => { setRemoving({ pilot: p, reason: '', confirm: '', everyone: false }); setErrors({}); }}>Remove</Button>}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                {statusOf(p, Date.now())}
                <span className="hint">Started {formatDate(p.startedAt)} · {count(p.classes, 'class', 'classes')} · {count(p.workspaces, 'workspace')}{others ? ` · ${count(others, 'open invitation')}` : ''}</span>
              </div>
              {waiting.map((i) => (
                <Banner key={i.email} tone="info" title={`Waiting for ${i.email}`}>
                  {i.emailed ? 'The invitation was emailed.' : 'No email was sent: tell them yourself.'} They become the admin when they sign up, or sign in and accept, with this exact address.
                </Banner>
              ))}
              <div className="grid3" style={{ marginTop: waiting.length ? 12 : 0 }}>
                <People title="Admins" list={p.admins} />
                <People title="Lecturers" list={p.lecturers} />
                <People title="Students" list={p.students} />
              </div>
            </Card>
          );
        })}

      </div>

      {adding?.done && (
        <Modal title="The pilot is ready" onClose={() => setAdding(null)} footer={<Button onClick={() => setAdding(null)}>Done</Button>}>
          <p style={{ margin: 0 }}>{adding.emailed ? `An invitation was emailed to ${adding.email}.` : `No email could be sent, so tell ${adding.email} yourself.`}</p>
          <p style={{ margin: 0 }}>They sign up with that exact address, or sign in and accept, and are the institution’s admin. Then they add lecturers and students from their own menu.</p>
        </Modal>
      )}
      {adding && !adding.done && (
        <Modal
          title="Start a pilot"
          onClose={() => setAdding(null)}
          footer={<><Button variant="secondary" onClick={() => setAdding(null)}>Cancel</Button><Button onClick={add} disabled={busy}>Start pilot</Button></>}
        >
          <Field label="Institution name" error={errors.name}><input value={adding.name} onChange={field('name')} /></Field>
          <Field label="Type">
            <select value={adding.type} onChange={field('type')}>{INSTITUTION_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t] || t}</option>)}</select>
          </Field>
          <Field label="Admin’s email address" hint="They don’t need an account yet." error={errors.email}><input type="email" autoComplete="off" value={adding.email} onChange={field('email')} /></Field>
          <div className="grid2">
            <Field label="Days" error={errors.days}><input inputMode="numeric" value={adding.days} onChange={field('days')} /></Field>
            <Field label="Students" error={errors.seats}><input inputMode="numeric" value={adding.seats} onChange={field('seats')} /></Field>
          </div>
          <Field label="AI-check words per student" hint={wordsHint(adding)} error={errors.wordsPerStudent}><input inputMode="numeric" value={adding.wordsPerStudent} onChange={field('wordsPerStudent')} /></Field>
        </Modal>
      )}

      {removing && (
        <Modal
          title={`Remove ${removing.pilot.name}?`}
          onClose={() => setRemoving(null)}
          footer={<><Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" onClick={remove} disabled={busy}>{busy ? 'Removing…' : 'Remove everything'}</Button></>}
        >
          <Banner tone="warn" title="This can’t be undone.">
            It removes {count(removing.pilot.admins.length, 'admin')}, {count(removing.pilot.lecturers.length, 'lecturer')} and {count(removing.pilot.students.length, 'student')}, and deletes {count(removing.pilot.classes, 'class', 'classes')} with their modules and assignments, {count(removing.pilot.workspaces, 'workspace')} with all writing, handed-in work and grades, and {count(removing.pilot.payments, 'invoice')}. The audit log is kept.
          </Banner>
          <p style={{ margin: 0 }}>Accounts made since the pilot started are deleted. Older accounts leave the pilot and become free accounts.</p>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" style={{ flex: 'none', width: 'auto', marginTop: 3 }} checked={removing.everyone} onChange={(e) => setRemoving((r) => ({ ...r, everyone: e.target.checked }))} />
            <span>Delete the older accounts too. People who belong to another institution are never deleted.</span>
          </label>
          <Field label="Reason (written to the audit log)" error={errors.reason}><textarea value={removing.reason} onChange={set(setRemoving)('reason')} /></Field>
          <Field label={`Type ${removing.pilot.name} to confirm`} error={errors.confirm}><input autoComplete="off" value={removing.confirm} onChange={set(setRemoving)('confirm')} /></Field>
        </Modal>
      )}

    </Page>
  );
}
