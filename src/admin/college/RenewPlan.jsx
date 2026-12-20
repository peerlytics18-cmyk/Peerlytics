// College admin: choose a plan, pay by bank transfer, send the journal number and the app paid
// with, then wait for a super admin to check them against the bank statement.
import React, { useMemo, useState } from 'react';
import { collegeApi } from '../../api';
import { subscribePlans } from '../../firebase/firestoreService';
import { WORDS_PER_CHECK, paymentAppsOf, formatNu, makeReference, planLength, toMillis } from '../../utils/billing.js';
import { paymentFormErrors, planTooSmall } from '../adminLogic';
import { useFlag } from '../../flags/FlagsProvider';
import Icon from '../icons';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Page, formatDateTime, useAction, useLive, useToast } from '../ui';
import { useCollegePlan } from './useCollegePlan';

const LABELS = ['Choose plan', 'Pay', 'Enter payment details', 'Verification'];
const today = () => new Date().toISOString().slice(0, 10);

function Steps({ step }) {
  return (
    <ol className="steps" aria-label="Steps">
      {LABELS.map((label, i) => {
        const n = i + 1;
        const cls = n < step ? 'done' : n === step ? 'now' : '';
        return (
          <li key={label} className={cls} aria-current={n === step ? 'step' : undefined}>
            <b aria-hidden="true">{n < step ? '✓' : n}</b>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

export default function RenewPlan({ go, user }) {
  const plan = useCollegePlan(user?.collegeId);
  const plans = useLive((cb) => subscribePlans(cb, { onSale: true }), []);
  const aiAvailable = useFlag('ai_checks_available');
  const toast = useToast();
  const { busy, run } = useAction();
  const [step, setStep] = useState(1);
  const [planId, setPlanId] = useState(null);
  const [reference] = useState(() => makeReference());
  const [form, setForm] = useState({ journalNo: '', amount: '', method: '', paidOn: today(), confirmed: false });
  const [errors, setErrors] = useState({});
  const [sentId, setSentId] = useState(null);

  const onSale = useMemo(() => [...(plans.data || [])].sort((a, b) => a.price - b.price), [plans.data]);
  const chosen = onSale.find((p) => p.id === planId) || null;
  const settings = plan.settings;

  if (plan.loading || plans.loading) return <Loading />;

  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reference);
      toast('Reference copied.');
    } catch {
      toast('Copy failed. Select the reference and copy it.', 'bad');
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const found = paymentFormErrors({ ...form, reference }, chosen, today());
    setErrors(found);
    if (Object.keys(found).length) return;
    const r = await run(() => collegeApi.submitPayment({
      planId: chosen.id,
      reference,
      journalNo: form.journalNo.trim().toUpperCase(),
      amount: Number(form.amount),
      method: form.method,
      paidOn: form.paidOn,
    }), 'Payment sent for checking.');
    if (r.ok) {
      setSentId(r.result?.id || null);
      setStep(4);
    }
  };

  const crumb = (
    <div className="crumb">
      <button type="button" onClick={() => go('ca-plan')}>Plan</button> / Renew
    </div>
  );

  let body;
  if (plan.pendingPayment && step < 4) {
    body = (
      <Card>
        <Banner tone="info" title="A payment is already being checked.">
          Journal {plan.pendingPayment.journalNo} · {formatNu(plan.pendingPayment.amount)}. You can send another once it has been checked.
        </Banner>
      </Card>
    );
  } else if (step === 1) {
    body = (
      <Card title="Choose a plan">
        {onSale.length === 0 ? (
          <Empty title="No plans on sale">Peerlytics has not published any plans yet. Try again later.</Empty>
        ) : (
          <div className={onSale.length > 2 ? 'grid3' : 'grid2'}>
            {onSale.map((p) => {
              const tooSmall = planTooSmall(p, plan.seatsUsed); // PEER-72
              return (
              <button key={p.id} type="button" className="plan" aria-pressed={planId === p.id} disabled={Boolean(tooSmall)} title={tooSmall || undefined} onClick={() => setPlanId(p.id)}>
                <h3>{p.name}</h3>
                <div className="price num">{formatNu(p.price)} <small>/ {planLength(p.days)}</small></div>
                <ul>
                  <li>{p.seats} lecturer seats</li>
                  <li className="num">Up to {Number(p.students || 0).toLocaleString('en-IN')} students a year, who join free</li>
                  <li className="num">{Number(p.aiPerMonth).toLocaleString('en-IN')} AI checks a month, each up to {WORDS_PER_CHECK.toLocaleString('en-IN')} words</li>
                </ul>
                {tooSmall && <p className="hint" role="note">{tooSmall}</p>}
              </button>
              );
            })}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
          <Button variant="secondary" onClick={() => go('ca-plan')}>Cancel</Button>
          <Button onClick={() => setStep(2)} disabled={!chosen}>Continue</Button>
        </div>
      </Card>
    );
  } else if (step === 2) {
    body = (
      <Card title={`Pay ${formatNu(chosen.price)}`}>
        {!settings ? (
          <Banner tone="warn" title="Payment details are not set up yet.">Contact Peerlytics support before you pay.</Banner>
        ) : (
          <div className="paybox">
            <div className="stack" style={{ gap: 18, minWidth: 0 }}>
              <dl className="kv">
                <dt>Bank</dt><dd>{settings.bank}</dd>
                <dt>Account name</dt><dd>{settings.accountName}</dd>
                <dt>Account number</dt><dd className="mono">{settings.accountNumber}</dd>
                <dt>Amount</dt><dd className="num">{formatNu(chosen.price)} exactly</dd>
              </dl>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Type this reference in the remarks</div>
                <div className="ref">
                  <span className="code">{reference}</span>
                  <Button variant="secondary" size="sm" onClick={copy}><Icon name="copy" size={16} /> Copy</Button>
                  <span className="hint" style={{ flex: 1, minWidth: 160 }}>It lets us match your payment to your institution.</span>
                </div>
              </div>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>How to pay</div>
                <ol className="how">
                  <li>Open your bank's app ({paymentAppsOf(settings).filter((a) => a !== 'Other').slice(0, 3).map((a) => a.replace(/\s*\(.*\)$/, '')).join(', ')} or another) and choose Transfer.</li>
                  <li>Pay {formatNu(chosen.price)} to the account above.</li>
                  <li>Put <span className="mono">{reference}</span> in the remarks.</li>
                  <li>Note the journal number on the success screen.</li>
                </ol>
              </div>
            </div>
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 22 }}>
          <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
          <Button onClick={() => setStep(3)} disabled={!settings}>I've paid · enter details</Button>
        </div>
      </Card>
    );
  } else if (step === 3) {
    body = (
      <Card title="Enter your payment details">
        <form onSubmit={submit} noValidate>
          <div className="grid2">
            <Field label="Journal number" hint="Shown on your bank app's success screen." error={errors.journalNo}>
              <input className="in mono" autoComplete="off" value={form.journalNo} onChange={set('journalNo')} />
            </Field>
            <Field label="Amount paid (Nu.)" hint={`Exactly ${chosen.price}.`} error={errors.amount}>
              <input className="in num" inputMode="numeric" value={form.amount} onChange={set('amount')} />
            </Field>
            <Field label="Payment app" error={errors.method}>
              <select value={form.method} onChange={set('method')}>
                <option value="">Choose the app you paid with</option>
                {paymentAppsOf(settings).map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Date paid" error={errors.paidOn}>
              <input type="date" max={today()} value={form.paidOn} onChange={set('paidOn')} />
            </Field>
          </div>
          <div className="shot" style={{ marginTop: 18 }}>
            <span><strong>Reference:</strong> <span className="mono">{reference}</span> · <strong>Plan:</strong> {chosen.name} · {formatNu(chosen.price)}</span>
            {settings?.refundPolicy && <span className="hint">{settings.refundPolicy}</span>}
          </div>
          <label className="check" style={{ marginTop: 14 }}>
            <input type="checkbox" checked={form.confirmed} onChange={set('confirmed')} aria-invalid={errors.confirmed ? true : undefined} />
            <span>I paid from the institution's or my own bank account and the details are correct.</span>
          </label>
          {errors.confirmed && <div className="err" style={{ marginTop: 6 }}>{errors.confirmed}</div>}
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
            <Button variant="secondary" onClick={() => setStep(2)}>Back</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Submit for verification'}</Button>
          </div>
        </form>
      </Card>
    );
  } else {
    const sent = plan.payments.find((p) => p.id === sentId || p.reference === reference);
    const st = sent?.status || 'pending';
    body = (
      <Card title={st === 'approved' ? 'Payment approved' : st === 'rejected' ? 'Payment not approved' : 'Waiting for verification'}>
        <ul className="tl">
          <li className="done">
            <b aria-hidden="true">✓</b>
            <div>
              <strong>Payment details sent</strong>
              <div className="s">Journal {sent?.journalNo || form.journalNo.toUpperCase()} · {sent?.method || form.method} · {formatNu(sent?.amount ?? form.amount)} · {formatDateTime(toMillis(sent?.submittedAt))}</div>
            </div>
          </li>
          <li className={st === 'pending' ? 'now' : 'done'}>
            <b aria-hidden="true">{st === 'pending' ? '2' : '✓'}</b>
            <div>
              <strong>Checked against the bank statement</strong>
              <div className="s">{settings?.verificationMessage || 'A Peerlytics admin checks it.'}</div>
            </div>
          </li>
          <li className={st === 'approved' ? 'done' : ''}>
            <b aria-hidden="true">{st === 'approved' ? '✓' : st === 'rejected' ? '!' : '3'}</b>
            <div>
              <strong>{st === 'rejected' ? 'Rejected' : 'Plan starts'}</strong>
              <div className="s">{st === 'rejected' ? sent?.reason : st === 'approved' ? 'Your plan is active. Give lecturers seats on the Lecturers page.' : 'Starts as soon as the payment is approved.'}</div>
            </div>
          </li>
        </ul>
        <div className="row">
          <Button variant="secondary" onClick={() => go('ca-plan')}>Back to the plan</Button>
          {st === 'rejected' && <Button onClick={() => { setStep(1); setSentId(null); }}>Try again</Button>}
        </div>
      </Card>
    );
  }

  return (
    <Page title="Choose or renew a plan" crumb={crumb} intro="Pay by bank transfer, then send us the journal number and the app you paid with. We check it and start the plan.">
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={plan.error || plans.error} />
        {!aiAvailable && (
          <Banner tone="warn" title="AI checking is not available right now.">
            A plan still gives you classes, assignments and handing in, but the AI checks in it can't be used until this is back.
          </Banner>
        )}
        <div className="card" style={{ padding: '16px 20px' }}><Steps step={step} /></div>
        {body}
      </div>
    </Page>
  );
}
