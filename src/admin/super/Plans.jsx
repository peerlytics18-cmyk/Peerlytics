// Super admin: plans priced per student per semester (PEER-73). Each plan gives every student a
// number of AI-check words, can sell extra words per 1,000, and may suggest the semester's dates.
// A subscription keeps a copy of its plan, so a price change applies to new subscriptions only.
// Archive a plan to stop selling it; only a plan no subscription ever used can be deleted.
import React, { useState } from 'react';
import { billingApi } from '../../api';
import { subscribePlans, subscribeSubscriptions } from '../../firebase/firestoreService';
import { formatNu } from '../../utils/billing.js';
import { NEW_PLAN, day, planFormErrors, planPayload, planToForm, priceQuote, words } from '../billingLogic';
import Icon from '../icons';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, useAction, useLive } from '../ui';

/** The price calculator on a plan's card (PEER-73 suggestion 6). */
function Calculator({ plan }) {
  const [seats, setSeats] = useState('100');
  const quote = priceQuote(plan, seats);
  return (
    <div className="calc">
      <Field label="Price for this many students">
        <input className="in num" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} />
      </Field>
      {quote ? (
        <p className="hint num" style={{ margin: 0 }}>
          <strong>{formatNu(quote.amountNu)}</strong> a semester · {words(quote.words)} for AI checks
        </p>
      ) : (
        <p className="hint" style={{ margin: 0 }}>Enter a whole number of students.</p>
      )}
    </div>
  );
}

export default function Plans() {
  const plans = useLive((cb) => subscribePlans(cb), []);
  const subs = useLive((cb) => subscribeSubscriptions(cb), []);
  const { busy, run } = useAction();
  const [editing, setEditing] = useState(null); // { id?, original?, form }
  const [deleting, setDeleting] = useState(null);
  const [errors, setErrors] = useState({});

  if (plans.loading) return <Loading />;
  // Plans from before PEER-73 (no price per student) are hidden; "Delete old billing records" removes them.
  const current = (plans.data || []).filter((p) => p.pricePerStudent != null);
  const rows = current.sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)) || a.pricePerStudent - b.pricePerStudent);
  const used = new Set((subs.data || []).map((s) => s.plan?.id).filter(Boolean));
  const canDelete = (p) => !subs.loading && !used.has(p.id);

  const open = (plan = null) => {
    setErrors({});
    setEditing({ id: plan?.id || null, original: plan, form: plan ? planToForm(plan) : NEW_PLAN });
  };
  const set = (key) => (e) => {
    setEditing((ed) => ({ ...ed, form: { ...ed.form, [key]: e.target.value } }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };
  const save = async () => {
    const e = planFormErrors(editing.form);
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = planPayload(editing.form);
    const r = await run(() => (editing.id ? billingApi.updatePlan(editing.id, body) : billingApi.createPlan(body)), editing.id ? 'Plan saved.' : 'Plan created.');
    if (r.ok) setEditing(null);
  };
  const archive = (p) => run(() => billingApi.archivePlan(p.id, !p.archived), p.archived ? `${p.name} can be sold again.` : `${p.name} is archived.`);
  const remove = async () => {
    const r = await run(() => billingApi.deletePlan(deleting.id), `${deleting.name} was deleted.`);
    if (r.ok || r.error?.code === 'PLAN_IN_USE') setDeleting(null);
  };

  const priceChanged = editing?.original && ['pricePerStudent', 'wordsPerStudent', 'extraPer1000'].some((k) => String(editing.original[k] ?? '') !== String(editing.form[k] ?? ''));

  return (
    <Page
      title="Plans"
      intro="Priced per student for one semester. Each student brings AI-check words to the institution’s pool."
      actions={<Button onClick={() => open()}><Icon name="plus" size={18} /> New plan</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={plans.error} />
        {rows.length === 0 ? (
          <Card><Empty title="No plans yet">Create a plan, then make a subscription for an institution on the Subscriptions page.</Empty></Card>
        ) : (
          <div className="grid3">
            {rows.map((p) => (
              <Card key={p.id}>
                <div className="stack">
                  <div className="row between">
                    <h3>{p.name}</h3>
                    {p.archived ? <Pill tone="mute">Archived</Pill> : <Pill tone="ok">For sale</Pill>}
                  </div>
                  <div className="price num">{formatNu(p.pricePerStudent)} <small>/ student / semester</small></div>
                  <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--muted)', fontSize: 14 }}>
                    <li className="num">{words(p.wordsPerStudent)} of AI checks per student</li>
                    <li className="num">{p.extraPer1000 == null ? 'No extra words for sale' : `Extra words: ${formatNu(p.extraPer1000)} per 1,000`}</li>
                    {p.maxStudents && <li className="num">At most {p.maxStudents.toLocaleString('en-IN')} students</li>}
                    {p.semesterStart && <li>Semester: {day(p.semesterStart)} to {day(p.semesterEnd)}</li>}
                  </ul>
                  <Calculator plan={p} />
                  <div className="row">
                    <Button size="sm" variant="secondary" onClick={() => open(p)}>Edit</Button>
                    <Button size="sm" variant="secondary" onClick={() => archive(p)} disabled={busy}>{p.archived ? 'Sell again' : 'Archive'}</Button>
                    {canDelete(p) && <Button size="sm" variant="ghostDanger" onClick={() => setDeleting(p)} disabled={busy}>Delete</Button>}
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
          <p>This can’t be undone. Only a plan no subscription ever used can be deleted; archive the others.</p>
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
            <Field label="Price per student per semester (Nu.)" error={errors.pricePerStudent}>
              <input className="in num" inputMode="numeric" value={editing.form.pricePerStudent} onChange={set('pricePerStudent')} />
            </Field>
            <Field label="AI-check words per student" hint="Added to the institution’s pool for each student paid for." error={errors.wordsPerStudent}>
              <input className="in num" inputMode="numeric" value={editing.form.wordsPerStudent} onChange={set('wordsPerStudent')} />
            </Field>
            <Field label="Extra words, per 1,000 (Nu.)" hint="Empty: no top-ups on this plan." error={errors.extraPer1000}>
              <input className="in num" inputMode="numeric" value={editing.form.extraPer1000} onChange={set('extraPer1000')} />
            </Field>
            <Field label="Most students" hint="Empty: no limit." error={errors.maxStudents}>
              <input className="in num" inputMode="numeric" value={editing.form.maxStudents} onChange={set('maxStudents')} />
            </Field>
            <Field label="Semester starts" hint="Optional: suggested for new subscriptions." error={errors.semesterStart}>
              <input type="date" className="in" value={editing.form.semesterStart} onChange={set('semesterStart')} />
            </Field>
            <Field label="Semester ends (last day)" error={errors.semesterEnd}>
              <input type="date" className="in" value={editing.form.semesterEnd} onChange={set('semesterEnd')} />
            </Field>
          </div>
          <p className="hint">A hand-in uses the words sent to the AI detector and to the writing analysis, so one 2,000-word document uses about 4,000 words. When the pool is used up, work is still handed in, without the AI check.</p>
          {priceChanged && <Banner tone="info" title="The new prices apply to new subscriptions only.">Subscriptions already made keep the plan they were sold with.</Banner>}
        </Modal>
      )}
    </Page>
  );
}
