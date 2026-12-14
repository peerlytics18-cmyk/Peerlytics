// Super admin: create and edit plans. A plan that was sold is hidden, never deleted; a price change
// applies to new payments only (each payment keeps a copy of the plan it was for). PEER-37: a hidden
// plan that nobody holds can be deleted; the server also refuses one that anybody ever paid for.
import React, { useState } from 'react';
import { billingApi } from '../../api';
import { subscribePlans, subscribeSubscriptions } from '../../firebase/firestoreService';
import { PLAN_MONTH_DAYS, WORDS_PER_CHECK, formatNu, planLength } from '../../utils/billing.js';
import { planFormErrors, planPayload } from '../adminLogic';
import Icon from '../icons';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, useAction, useLive } from '../ui';

const BLANK = { name: '', price: '', days: String(PLAN_MONTH_DAYS), seats: '', students: '', aiPerMonth: '', hidden: false };

export default function Plans() {
  const plans = useLive((cb) => subscribePlans(cb), []);
  const subs = useLive((cb) => subscribeSubscriptions(cb), []);
  const { busy, run } = useAction();
  const [editing, setEditing] = useState(null); // { id?, form }
  const [deleting, setDeleting] = useState(null); // a plan
  const [errors, setErrors] = useState({});

  if (plans.loading) return <Loading />;
  const rows = [...(plans.data || [])].sort((a, b) => Number(a.hidden) - Number(b.hidden) || a.price - b.price);
  const held = new Set((subs.data || []).map((s) => s.planId));
  const canDelete = (p) => p.hidden && !subs.loading && !held.has(p.id);
  const remove = async () => {
    const r = await run(() => billingApi.deletePlan(deleting.id), `${deleting.name} was deleted.`);
    if (r.ok || r.error?.code === 'PLAN_IN_USE') setDeleting(null);
  };

  const open = (plan = null) => {
    setErrors({});
    setEditing({
      id: plan?.id || null,
      original: plan,
      form: plan ? { name: plan.name, price: String(plan.price), days: String(plan.days), seats: String(plan.seats), students: String(plan.students ?? ''), aiPerMonth: String(plan.aiPerMonth), hidden: Boolean(plan.hidden) } : BLANK,
    });
  };
  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setEditing((ed) => ({ ...ed, form: { ...ed.form, [key]: value } }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const save = async () => {
    const e = planFormErrors(editing.form);
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = planPayload(editing.form);
    const r = await run(
      () => (editing.id ? billingApi.updatePlan(editing.id, body) : billingApi.createPlan(body)),
      editing.id ? 'Plan saved.' : 'Plan created.'
    );
    if (r.ok) setEditing(null);
  };

  const toggleHidden = (p) =>
    run(
      () => billingApi.updatePlan(p.id, { name: p.name, price: p.price, days: p.days, seats: p.seats, students: p.students, aiPerMonth: p.aiPerMonth, hidden: !p.hidden }),
      p.hidden ? `${p.name} is on sale again.` : `${p.name} is hidden from institutions.`
    );

  const priceChanged = editing?.original && String(editing.original.price) !== String(editing.form.price);

  return (
    <Page
      title="Plans"
      intro="What colleges, universities and schools can buy. Hide a plan to stop selling it; those that already have it keep it."
      actions={<Button onClick={() => open()}><Icon name="plus" size={18} /> New plan</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={plans.error} />
        {rows.length === 0 ? (
          <Card><Empty title="No plans yet">Create a plan so institutions can pay for seats.</Empty></Card>
        ) : (
          <div className="grid3">
            {rows.map((p) => (
              <Card key={p.id}>
                <div className="stack">
                  <div className="row between">
                    <h3>{p.name}</h3>
                    {p.hidden ? <Pill tone="mute">Hidden</Pill> : <Pill tone="ok">On sale</Pill>}
                  </div>
                  <div className="price num">{formatNu(p.price)} <small>/ {planLength(p.days)}</small></div>
                  <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--muted)', fontSize: 14 }}>
                    <li>{p.seats} lecturer seats</li>
                    <li className="num">{Number(p.students || 0).toLocaleString('en-IN')} students a year</li>
                    <li className="num">{Number(p.aiPerMonth).toLocaleString('en-IN')} AI checks a month</li>
                  </ul>
                  <div className="row">
                    <Button size="sm" variant="secondary" onClick={() => open(p)}>Edit</Button>
                    <Button size="sm" variant="secondary" onClick={() => toggleHidden(p)} disabled={busy}>{p.hidden ? 'Show' : 'Hide'}</Button>
                    {canDelete(p) && <Button size="sm" variant="danger" onClick={() => setDeleting(p)} disabled={busy}>Delete</Button>}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {deleting && (
        <Modal
          title={`Delete ${deleting.name}?`}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button>
              <Button variant="danger" onClick={remove} disabled={busy}>Delete plan</Button>
            </>
          }
        >
          <p>This can't be undone. Only a plan that nobody has paid for or held can be deleted; a plan that was sold stays hidden instead, so its payments still show what was bought.</p>
        </Modal>
      )}

      {editing && (
        <Modal
          title={editing.id ? `Edit ${editing.original.name}` : 'New plan'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button onClick={save} disabled={busy}>{editing.id ? 'Save plan' : 'Create plan'}</Button>
            </>
          }
        >
          <Field label="Name" error={errors.name}><input value={editing.form.name} onChange={set('name')} /></Field>
          <div className="grid2">
            <Field label="Price (Nu.)" error={errors.price}><input className="in num" inputMode="numeric" value={editing.form.price} onChange={set('price')} /></Field>
            <Field label="Length (days)" hint="30 is one month." error={errors.days}><input className="in num" inputMode="numeric" value={editing.form.days} onChange={set('days')} /></Field>
            <Field label="Lecturer seats" error={errors.seats}><input className="in num" inputMode="numeric" value={editing.form.seats} onChange={set('seats')} /></Field>
            <Field label="Students a year" error={errors.students}><input className="in num" inputMode="numeric" value={editing.form.students} onChange={set('students')} /></Field>
            <Field label="AI checks a month" error={errors.aiPerMonth}><input className="in num" inputMode="numeric" value={editing.form.aiPerMonth} onChange={set('aiPerMonth')} /></Field>
          </div>
          <p className="hint">One AI check covers up to {WORDS_PER_CHECK.toLocaleString('en-IN')} words; longer work uses more. When the checks or places run out, the limit really stops.</p>
          <label className="check">
            <input type="checkbox" checked={editing.form.hidden} onChange={set('hidden')} />
            <span>Hidden (institutions can't choose it)</span>
          </label>
          {priceChanged && <Banner tone="info" title="The new price applies to new payments only.">Payments already sent keep the price they were sent with.</Banner>}
        </Modal>
      )}
    </Page>
  );
}
