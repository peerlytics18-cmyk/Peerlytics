// Super admin: the account every payment goes into, the apps payers can choose, the verification
// message, grace days, the price of one AI check and the refund text. Every save is written to the
// audit log. PEER-36: a changed account number is typed twice and confirmed, a preview shows what
// payers see, the last change is named, and leaving with unsaved changes asks first.
import React, { useEffect, useMemo, useState } from 'react';
import { billingApi } from '../../api';
import { subscribePaymentSettings } from '../../firebase/firestoreService';
import { APPROVAL_TIME, CHECK_MAX_WORDS, CHECK_PRICE, MAX_GRACE_DAYS, MAX_PAYMENT_APPS, PAYMENT_METHODS, formatNu, paymentAppsOf, toMillis } from '../../utils/billing.js';
import { accountNumberChanged, settingsFormErrors } from '../adminLogic';
import { Banner, Button, Card, ErrorNote, Field, Loading, Modal, Page, formatDateTime, useAction, useLeaveGuard, useLive } from '../ui';

const toForm = (s) => ({
  accountName: s?.accountName || '',
  accountNumber: s?.accountNumber || '',
  accountNumberConfirm: '',
  bank: s?.bank || '',
  verificationMessage: s?.verificationMessage || '',
  graceDays: String(s?.graceDays ?? 7),
  checkPrice: String(s?.checkPrice ?? CHECK_PRICE),
  refundPolicy: s?.refundPolicy || '',
  paymentApps: paymentAppsOf(s),
});

// What is compared to decide whether there are unsaved changes.
const comparable = (f) => JSON.stringify({ ...f, accountNumberConfirm: '', paymentApps: f.paymentApps.map((a) => a.trim()) });

export default function PaymentSettings() {
  const settings = useLive((cb) => subscribePaymentSettings(cb), []);
  const { busy, run } = useAction();
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!settings.loading && form === null) setForm(toForm(settings.data));
  }, [settings.loading, settings.data, form]);

  const savedForm = useMemo(() => toForm(settings.data), [settings.data]);
  const dirty = Boolean(form) && comparable(form) !== comparable(savedForm);
  useLeaveGuard(dirty, 'Your payment settings are not saved. Leave without saving?');

  if (settings.loading || !form) return <Loading />;

  const saved = settings.data || null;
  const changingAccount = accountNumberChanged(form, saved);

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };
  const setApp = (i, value) => {
    setForm((f) => ({ ...f, paymentApps: f.paymentApps.map((a, j) => (j === i ? value : a)) }));
    setErrors((er) => ({ ...er, paymentApps: undefined }));
  };
  const removeApp = (i) => setForm((f) => ({ ...f, paymentApps: f.paymentApps.filter((_, j) => j !== i) }));
  const moveApp = (i, step) =>
    setForm((f) => {
      const apps = [...f.paymentApps];
      const j = i + step;
      if (j < 0 || j >= apps.length) return f;
      [apps[i], apps[j]] = [apps[j], apps[i]];
      return { ...f, paymentApps: apps };
    });

  const save = async () => {
    const r = await run(
      () =>
        billingApi.savePaymentSettings({
          accountName: form.accountName.trim(),
          accountNumber: form.accountNumber.trim(),
          bank: form.bank.trim(),
          verificationMessage: form.verificationMessage.trim(),
          graceDays: Number(form.graceDays),
          checkPrice: Number(form.checkPrice),
          refundPolicy: form.refundPolicy.trim(),
          paymentApps: form.paymentApps.map((a) => a.trim()),
        }),
      'Payment settings saved.'
    );
    setConfirming(false);
    // Keep what was saved on screen; the live settings catch up a moment later.
    if (r.ok) setForm((f) => ({ ...f, accountNumberConfirm: '', paymentApps: f.paymentApps.map((a) => a.trim()) }));
  };

  const submit = (e) => {
    e.preventDefault();
    const found = settingsFormErrors(form, saved);
    setErrors(found);
    if (Object.keys(found).length) return;
    // Money goes to this account: changing an existing one is confirmed once more.
    if (changingAccount && saved?.accountNumber) setConfirming(true);
    else save();
  };

  const apps = form.paymentApps.map((a) => a.trim()).filter(Boolean);
  const changedAt = toMillis(saved?.updatedAt);

  return (
    <Page title="Payment settings" intro="What people see when they pay. Changes are written to the audit log.">
      <form onSubmit={submit} noValidate className="stack" style={{ gap: 18 }}>
        <ErrorNote error={settings.error} />
        {changedAt ? (
          <p className="hint" style={{ margin: 0 }}>Last changed by {saved.updatedByName || 'a super admin'} on {formatDateTime(changedAt)}.</p>
        ) : (
          <Banner tone="warn" title="Payments are not set up yet.">Nobody can pay until these settings are saved.</Banner>
        )}
        {dirty && <Banner tone="info" title="You have unsaved changes.">Save them, or use Undo changes.</Banner>}

        <div className="settings-grid">
          <div className="stack" style={{ gap: 18, minWidth: 0 }}>
            <Card title="Bank account">
              <div className="stack">
                <p className="hint" style={{ margin: 0 }}>Every payment, from institutions and from students, goes into this account. People pay with their bank's app and send the journal number.</p>
                <Field label="Account name" error={errors.accountName}><input value={form.accountName} onChange={set('accountName')} /></Field>
                <Field label="Account number" error={errors.accountNumber}><input className="in mono" inputMode="numeric" autoComplete="off" value={form.accountNumber} onChange={set('accountNumber')} /></Field>
                {changingAccount && (
                  <Field label="Type the account number again" hint="So a typing mistake can't send payments to the wrong account." error={errors.accountNumberConfirm}>
                    <input className="in mono" inputMode="numeric" autoComplete="off" value={form.accountNumberConfirm} onChange={set('accountNumberConfirm')} />
                  </Field>
                )}
                <Field label="Bank" error={errors.bank}><input value={form.bank} onChange={set('bank')} /></Field>
              </div>
            </Card>

            <Card title="Payment apps" actions={<Button size="sm" variant="secondary" onClick={() => setForm((f) => ({ ...f, paymentApps: [...PAYMENT_METHODS] }))}>Use the default list</Button>}>
              <div className="stack">
                <p className="hint" style={{ margin: 0 }}>Payers choose the app they paid with from this list, in this order. A payment naming another app is refused.</p>
                <ul className="applist" aria-label="Payment apps">
                  {form.paymentApps.map((app, i) => (
                    <li key={i}>
                      <label className="sr-only" htmlFor={`app-${i}`}>App {i + 1}</label>
                      <input id={`app-${i}`} className={`in${errors.paymentApps && app.trim().length < 2 ? ' bad' : ''}`} value={app} maxLength={60} onChange={(e) => setApp(i, e.target.value)} />
                      <Button size="sm" variant="secondary" onClick={() => moveApp(i, -1)} disabled={i === 0} aria-label={`Move ${app || 'app'} up`}>↑</Button>
                      <Button size="sm" variant="secondary" onClick={() => moveApp(i, 1)} disabled={i === form.paymentApps.length - 1} aria-label={`Move ${app || 'app'} down`}>↓</Button>
                      <Button size="sm" variant="ghostDanger" onClick={() => removeApp(i)} disabled={form.paymentApps.length === 1} aria-label={`Remove ${app || 'app'}`}>Remove</Button>
                    </li>
                  ))}
                </ul>
                {errors.paymentApps && <span className="err" role="alert">{errors.paymentApps}</span>}
                <div>
                  <Button size="sm" variant="secondary" onClick={() => setForm((f) => ({ ...f, paymentApps: [...f.paymentApps, ''] }))} disabled={form.paymentApps.length >= MAX_PAYMENT_APPS}>
                    Add an app
                  </Button>
                </div>
              </div>
            </Card>

            <Card title="Checking and refunds">
              <div className="stack">
                <Field label="Verification message" hint="Shown while a payment waits, e.g. how long checking takes." error={errors.verificationMessage}>
                  <textarea value={form.verificationMessage} onChange={set('verificationMessage')} />
                </Field>
                <Field label="Grace days" hint={`Days an institution keeps its seats after the plan ends (0 to ${MAX_GRACE_DAYS}).`} error={errors.graceDays}>
                  <input className="in num" inputMode="numeric" value={form.graceDays} onChange={set('graceDays')} style={{ maxWidth: 160 }} />
                </Field>
                <Field label="Price of one AI check without a plan (Nu.)" hint={`For one document, check only (it never submits), up to ${CHECK_MAX_WORDS.toLocaleString('en-IN')} words. Students are told that approval takes ${APPROVAL_TIME}.`} error={errors.checkPrice}>
                  <input className="in num" inputMode="numeric" value={form.checkPrice} onChange={set('checkPrice')} style={{ maxWidth: 160 }} />
                </Field>
                <Field label="Refund policy" error={errors.refundPolicy}>
                  <textarea value={form.refundPolicy} onChange={set('refundPolicy')} />
                </Field>
              </div>
            </Card>
          </div>

          <aside className="settings-preview" aria-label="What payers see">
            <Card title="What payers see">
              <div className="stack" style={{ gap: 14 }}>
                <dl className="kv">
                  <dt>Bank</dt><dd>{form.bank.trim() || <span className="hint">Not set</span>}</dd>
                  <dt>Account name</dt><dd>{form.accountName.trim() || <span className="hint">Not set</span>}</dd>
                  <dt>Account number</dt><dd className="mono">{form.accountNumber.trim() || <span className="hint">Not set</span>}</dd>
                  <dt>One AI check</dt><dd className="num">{Number(form.checkPrice) > 0 ? formatNu(Number(form.checkPrice)) : '—'}</dd>
                </dl>
                <div>
                  <div className="lbl-sm">Apps they can choose</div>
                  <ol className="appchips">{apps.map((a) => <li key={a}>{a}</li>)}</ol>
                </div>
                {form.verificationMessage.trim() && (
                  <div>
                    <div className="lbl-sm">While it is checked</div>
                    <p style={{ margin: 0 }}>{form.verificationMessage.trim()}</p>
                  </div>
                )}
                {form.refundPolicy.trim() && (
                  <div>
                    <div className="lbl-sm">Refunds</div>
                    <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{form.refundPolicy.trim()}</p>
                  </div>
                )}
              </div>
            </Card>
          </aside>
        </div>

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={() => { setForm(toForm(settings.data)); setErrors({}); }} disabled={busy || !dirty}>Undo changes</Button>
          <Button type="submit" disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save settings'}</Button>
        </div>
      </form>

      {confirming && (
        <Modal
          title="Change the account every payment goes into?"
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
              <Button variant="danger" onClick={save} disabled={busy}>Yes, change the account</Button>
            </>
          }
        >
          <dl className="kv">
            <dt>Now</dt><dd className="mono">{saved.accountNumber}</dd>
            <dt>New</dt><dd className="mono">{form.accountNumber.trim()}</dd>
          </dl>
          <Banner tone="warn" title="Check it against the bank's papers.">From the moment you save, every new payment goes to the new account. Payments already sent are not changed.</Banner>
        </Modal>
      )}
    </Page>
  );
}
