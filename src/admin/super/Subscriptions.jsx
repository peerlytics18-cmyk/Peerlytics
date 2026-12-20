// Super admin: every institution's semester subscriptions (PEER-73). A new one waits for its
// invoice to be paid (Invoices). From here: renew for next semester in one click, invoice extra
// words or more students, suspend, resume, or cancel one nobody paid for. Every change is written
// to the audit log by the server.
import React, { useState } from 'react';
import { billingApi } from '../../api';
import { subscribeColleges, subscribePlans, subscribeSubscriptions } from '../../firebase/firestoreService';
import { formatNu } from '../../utils/billing.js';
import {
  STATUS_PILL,
  SUBSCRIPTION_FILTERS,
  day,
  lastDayOf,
  nextSemesterDates,
  periodLabel,
  priceQuote,
  adjustErrors,
  seatsErrors,
  subscriptionActions,
  subscriptionFormErrors,
  subscriptionRows,
  topUpErrors,
  topUpPrice,
  words,
} from '../billingLogic';
import { reasonError } from '../adminLogic';
import Icon from '../icons';
import { Banner, Button, Card, Chips, Empty, ErrorNote, Field, FilterSelect, Loading, Meter, Modal, Page, Pill, useAction, useLive, useToast } from '../ui';

const FILTER_LABEL = { all: 'All', running: 'Running', ending: 'Ends soon', scheduled: 'Starts later', pending: 'Waiting for payment', suspended: 'Suspended', expired: 'Ended', cancelled: 'Cancelled' };
const BLANK = { collegeId: '', planId: '', seats: '', startOn: '', endOn: '', words: '', pricePer1000: '', reason: '' };

export default function Subscriptions({ go }) {
  const subs = useLive((cb) => subscribeSubscriptions(cb), []);
  const colleges = useLive((cb) => subscribeColleges(cb), []);
  const plans = useLive((cb) => subscribePlans(cb), []);
  const { busy, run } = useAction();
  const toast = useToast();
  const [filter, setFilter] = useState('all');
  const [collegeId, setCollegeId] = useState('all');
  const [modal, setModal] = useState(null); // { kind: new|renew|topup|seats|adjust|suspend|resume|cancel, sub? }
  const [form, setForm] = useState(BLANK);
  const [errors, setErrors] = useState({});

  if (subs.loading) return <Loading />;
  const semesterSubs = (subs.data || []).filter((s) => s.kind === 'semester');
  const rows = subscriptionRows(semesterSubs, { filter, collegeId });
  const onSale = (plans.data || []).filter((p) => p.pricePerStudent != null && !p.archived);
  const planOf = (id) => (plans.data || []).find((p) => p.id === id) || null;

  const open = (kind, sub = null) => {
    const base = { ...BLANK };
    if (kind === 'renew') Object.assign(base, nextSemesterDates(sub), { seats: String(sub.seats) });
    setForm(base);
    setErrors({});
    setModal({ kind, sub });
  };
  const set = (key) => (e) => {
    const value = e.target.value;
    setForm((f) => {
      const next = { ...f, [key]: value };
      // A plan with semester dates suggests them.
      const plan = key === 'planId' ? planOf(value) : null;
      if (plan?.semesterStart && !f.startOn && !f.endOn) Object.assign(next, { startOn: plan.semesterStart, endOn: plan.semesterEnd });
      return next;
    });
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const sub = modal?.sub;
  const plan = modal?.kind === 'new' ? planOf(form.planId) : sub ? planOf(sub.plan?.id) || sub.plan : null;
  const quote = ['new', 'renew'].includes(modal?.kind) ? priceQuote(modal.kind === 'new' ? plan : planOf(sub.plan?.id) || sub.plan, form.seats) : null;
  const per1000 = sub?.plan?.extraPer1000 ?? null;
  const topUp = modal?.kind === 'topup' ? topUpPrice(per1000 ?? (form.pricePer1000 === '' ? null : Number(form.pricePer1000)), form.words) : null;
  const seatsQuote = modal?.kind === 'seats' ? priceQuote(sub.plan, form.seats) : null;

  const confirm = async () => {
    const k = modal.kind;
    let e = {};
    if (k === 'new') e = subscriptionFormErrors(form, plan);
    if (k === 'renew') e = subscriptionFormErrors(form, planOf(sub.plan?.id) || sub.plan, { needsCollege: false });
    if (k === 'topup') e = topUpErrors(form, { needsPrice: per1000 == null });
    if (k === 'seats') e = seatsErrors(form, sub);
    if (k === 'adjust') e = adjustErrors(form, sub); // PEER-74
    if (['suspend', 'resume', 'cancel'].includes(k)) {
      const r = reasonError(form.reason);
      if (r) e.reason = r;
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    const reason = form.reason.trim() || undefined;
    const action = {
      new: () => billingApi.createSubscription({ collegeId: form.collegeId, planId: form.planId, seats: Number(form.seats), startOn: form.startOn, endOn: form.endOn, ...(reason ? { reason } : {}) }),
      renew: () => billingApi.renewSubscription(sub.id, { seats: Number(form.seats), startOn: form.startOn, endOn: form.endOn, ...(reason ? { reason } : {}) }),
      topup: () => billingApi.topUpSubscription(sub.id, { words: Number(form.words), pricePer1000: per1000 == null ? Number(form.pricePer1000) : undefined, reason }),
      seats: () => billingApi.addSubscriptionSeats(sub.id, { seats: Number(form.seats), reason }),
      adjust: () => billingApi.adjustSubscriptionWords(sub.id, { words: Number(form.words), reason: form.reason.trim() }),
      suspend: () => billingApi.suspendSubscription(sub.id, form.reason.trim()),
      resume: () => billingApi.resumeSubscription(sub.id, form.reason.trim()),
      cancel: () => billingApi.cancelSubscription(sub.id, form.reason.trim()),
    }[k];
    const invoiced = (r) => `Invoice ${r?.invoice} was issued for ${formatNu(r?.amountNu ?? r?.totalNu)}. It counts once it is paid.`;
    const r = await run(action, null);
    if (!r.ok) return;
    setModal(null);
    toast(['new', 'renew', 'topup', 'seats'].includes(k) ? invoiced(r.result) : {
      suspend: 'Subscription suspended.',
      resume: 'Subscription resumed.',
      cancel: 'Subscription cancelled.',
      adjust: `The pool now has ${words(r.result?.wordsTotal)}. No invoice was issued.`,
    }[k]);
  };

  const title = modal && {
    new: 'New subscription',
    renew: `Next semester for ${sub?.collegeName}`,
    topup: `Extra words for ${sub?.collegeName}`,
    seats: `More students for ${sub?.collegeName}`,
    adjust: `Adjust ${sub?.collegeName}’s words`,
    suspend: `Suspend ${sub?.collegeName}’s subscription?`,
    resume: `Resume ${sub?.collegeName}’s subscription?`,
    cancel: `Cancel ${sub?.collegeName}’s unpaid subscription?`,
  }[modal.kind];
  const confirmLabel = modal && { new: 'Issue invoice', renew: 'Issue invoice', topup: 'Issue invoice', seats: 'Issue invoice', adjust: 'Adjust words', suspend: 'Suspend', resume: 'Resume', cancel: 'Cancel subscription' }[modal.kind];

  return (
    <Page
      title="Subscriptions"
      intro="One per institution per semester, paid by invoice. A subscription runs once its invoice is paid."
      actions={<Button onClick={() => open('new')}><Icon name="plus" size={18} /> New subscription</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={subs.error} />
        <Card>
          <div className="row between" style={{ gap: 12, flexWrap: 'wrap' }}>
            <Chips label="Filter by status" value={filter} onChange={setFilter} options={SUBSCRIPTION_FILTERS.map((id) => ({ id, label: FILTER_LABEL[id] }))} />
            <FilterSelect label="Institution" value={collegeId} onChange={setCollegeId} all="Every institution" options={(colleges.data || []).map((c) => ({ id: c.id, name: c.name }))} />
          </div>
          {rows.length === 0 ? (
            <Empty title={filter === 'all' ? 'No subscriptions yet' : `No ${FILTER_LABEL[filter].toLowerCase()} subscriptions`}>
              {filter === 'all' ? 'Make one with New subscription; it starts when its invoice is paid.' : null}
            </Empty>
          ) : (
            <div className="tw" style={{ marginTop: 12 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Institution</th><th scope="col">Plan and dates</th><th scope="col" className="r">Students</th>
                    <th scope="col">AI-check words</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => {
                    const pill = STATUS_PILL[s.state.status] || STATUS_PILL.none;
                    const can = subscriptionActions(s);
                    return (
                      <tr key={s.id}>
                        <td><strong>{s.collegeName}</strong>{s.source === 'pilot' && <span className="s">Pilot</span>}</td>
                        <td>{s.plan?.name}<span className="s">{periodLabel(s.startsAt, s.endsAt)}</span></td>
                        <td className="r num">{Number(s.studentsCounted || 0).toLocaleString('en-IN')} / {Number(s.seats || 0).toLocaleString('en-IN')}</td>
                        <td style={{ minWidth: 170 }}>
                          <Meter value={s.pool.used} max={s.pool.total} warnAt={0.8} label={`${s.collegeName}: words used`} />
                          <span className="s num">{words(s.pool.used)} of {s.pool.total.toLocaleString('en-IN')}{s.pool.reserved ? ` · ${s.pool.reserved.toLocaleString('en-IN')} in use now` : ''}</span>
                        </td>
                        <td>
                          <Pill tone={pill.tone}>{pill.label}</Pill>
                          {s.state.daysLeft != null && ['running', 'ending'].includes(s.state.status) && <span className="s">{s.state.daysLeft} days left</span>}
                          {s.status === 'pending' && s.invoice && <span className="s mono">{s.invoice}</span>}
                          {s.status === 'suspended' && s.suspendedReason && <span className="s">{s.suspendedReason}</span>}
                        </td>
                        <td>
                          <div className="acts">
                            {can.renew && <Button size="sm" variant="secondary" onClick={() => open('renew', s)} disabled={busy}>Renew next semester</Button>}
                            {can.topUpCustom && <Button size="sm" variant="secondary" onClick={() => open('topup', s)} disabled={busy}>Extra words</Button>}
                            {can.seats && <Button size="sm" variant="secondary" onClick={() => open('seats', s)} disabled={busy}>More students</Button>}
                            {can.topUpCustom && <Button size="sm" variant="secondary" onClick={() => open('adjust', s)} disabled={busy}>Adjust words</Button>}
                            {can.resume && <Button size="sm" variant="secondary" onClick={() => open('resume', s)} disabled={busy}>Resume</Button>}
                            {can.suspend && <Button size="sm" variant="ghostDanger" onClick={() => open('suspend', s)} disabled={busy}>Suspend</Button>}
                            {can.cancel && <Button size="sm" variant="ghostDanger" onClick={() => open('cancel', s)} disabled={busy}>Cancel</Button>}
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

      {modal && (
        <Modal
          wide={['new', 'renew'].includes(modal.kind)}
          title={title}
          onClose={() => setModal(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setModal(null)}>Back</Button>
              <Button variant={['suspend', 'cancel'].includes(modal.kind) ? 'danger' : 'primary'} onClick={confirm} disabled={busy}>{confirmLabel}</Button>
            </>
          }
        >
          {modal.kind === 'new' && (
            <>
              <div className="grid2">
                <Field label="Institution" error={errors.collegeId}>
                  <select value={form.collegeId} onChange={set('collegeId')}>
                    <option value="">Choose an institution</option>
                    {(colleges.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label="Plan" error={errors.planId}>
                  <select value={form.planId} onChange={set('planId')}>
                    <option value="">Choose a plan</option>
                    {onSale.map((p) => <option key={p.id} value={p.id}>{p.name} · {formatNu(p.pricePerStudent)} a student</option>)}
                  </select>
                </Field>
              </div>
              {onSale.length === 0 && <Banner tone="info" title="No plans for sale." action={<Button size="sm" variant="secondary" onClick={() => go('sa-plans')}>Open Plans</Button>}>Create a plan first.</Banner>}
            </>
          )}
          {['new', 'renew'].includes(modal.kind) && (
            <>
              {modal.kind === 'renew' && <p style={{ margin: 0 }}>{sub.plan?.name} again, starting the day after {day(sub.endsAt, { last: true })}. Change anything before issuing the invoice.</p>}
              <div className="grid3">
                <Field label="Students" error={errors.seats}><input className="in num" inputMode="numeric" value={form.seats} onChange={set('seats')} /></Field>
                <Field label="First day" error={errors.startOn}><input type="date" className="in" value={form.startOn} onChange={set('startOn')} /></Field>
                <Field label="Last day" error={errors.endOn}><input type="date" className="in" value={form.endOn} onChange={set('endOn')} /></Field>
              </div>
              {quote && (
                <Banner tone="info" title={`Invoice for ${formatNu(quote.amountNu)}`}>
                  {quote.seats.toLocaleString('en-IN')} students × {formatNu(quote.perStudent)} · {words(quote.words)} for AI checks ({words(quote.wordsPerStudent)} each). It runs once the invoice is paid.
                </Banner>
              )}
            </>
          )}
          {modal.kind === 'topup' && (
            <>
              <p style={{ margin: 0 }}>Words left now: <strong className="num">{sub.pool.left.toLocaleString('en-IN')}</strong> of {sub.pool.total.toLocaleString('en-IN')}. They are added when the invoice is paid.</p>
              <div className="grid2">
                <Field label="Words" hint="Rounded up to the thousand." error={errors.words}><input className="in num" inputMode="numeric" value={form.words} onChange={set('words')} /></Field>
                {per1000 == null ? (
                  <Field label="Price per 1,000 words (Nu.)" hint="This plan has no top-up price." error={errors.pricePer1000}><input className="in num" inputMode="numeric" value={form.pricePer1000} onChange={set('pricePer1000')} /></Field>
                ) : (
                  <Field label="Price per 1,000 words"><input className="in num" value={formatNu(per1000)} readOnly /></Field>
                )}
              </div>
              {topUp && <Banner tone="info" title={`Invoice for ${formatNu(topUp.amountNu)}`}>{words(topUp.words)}.</Banner>}
            </>
          )}
          {modal.kind === 'seats' && (
            <>
              <p style={{ margin: 0 }}>Paid for now: <strong className="num">{sub.seats}</strong> students, {sub.studentsCounted || 0} counted. Each new student costs the plan’s price and brings its words.</p>
              <Field label="More students" error={errors.seats}><input className="in num" inputMode="numeric" value={form.seats} onChange={set('seats')} /></Field>
              {seatsQuote && <Banner tone="info" title={`Invoice for ${formatNu(seatsQuote.amountNu)}`}>{seatsQuote.seats} students × {formatNu(seatsQuote.perStudent)} · {words(seatsQuote.words)}.</Banner>}
            </>
          )}
          {modal.kind === 'adjust' && (
            <>
              <p style={{ margin: 0 }}>
                For corrections without an invoice, for example a check that used words but showed nothing. Now: <strong className="num">{sub.pool.used.toLocaleString('en-IN')}</strong> of {sub.pool.total.toLocaleString('en-IN')} used, {sub.pool.left.toLocaleString('en-IN')} left.
              </p>
              <Field label="Words" hint="A positive number gives words back; a negative one (for example -2000) takes them away." error={errors.words}>
                <input className="in num" inputMode="numeric" value={form.words} onChange={set('words')} />
              </Field>
            </>
          )}
          {modal.kind === 'suspend' && <p style={{ margin: 0 }}>Lecturers can’t make assignments and work is handed in without the AI check until you resume it. Its admins see your reason.</p>}
          {modal.kind === 'resume' && <p style={{ margin: 0 }}>It runs again until {lastDayOf(sub.endsAt)}.</p>}
          {modal.kind === 'cancel' && <p style={{ margin: 0 }}>Its unpaid invoice is voided. Nothing was paid, so nothing is refunded.</p>}
          <Field label={['suspend', 'resume', 'cancel', 'adjust'].includes(modal.kind) ? 'Reason (written to the audit log)' : 'Note for the audit log (optional)'} error={errors.reason}>
            <textarea value={form.reason} onChange={set('reason')} />
          </Field>
        </Modal>
      )}
    </Page>
  );
}
