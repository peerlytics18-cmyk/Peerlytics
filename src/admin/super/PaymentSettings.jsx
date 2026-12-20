// Super admin: the bank account printed on every invoice, how many days an invoice gives to pay,
// a note and the refund text. Every save is written to the audit log. PEER-36: a changed account
// number is typed twice and confirmed, a preview shows what the invoice says, the last change is
// named, and leaving with unsaved changes asks first. PEER-73: the old billing records (payments
// by journal number, seats, single checks) can be deleted once, with a reason.
import React, { useEffect, useMemo, useState } from 'react';
import { billingApi } from '../../api';
import { subscribePaymentSettings } from '../../firebase/firestoreService';
import { toMillis } from '../../utils/billing.js';
import { accountNumberChanged, settingsFormErrors, settingsPayload } from '../billingLogic';
import { reasonError } from '../adminLogic';
import { Banner, Button, Card, ErrorNote, Field, Loading, Modal, Page, formatDateTime, useAction, useLeaveGuard, useLive } from '../ui';

const toForm = (s) => ({
  accountName: s?.accountName || '',
  accountNumber: s?.accountNumber || '',
  accountNumberConfirm: '',
  bank: s?.bank || '',
  dueDays: String(s?.dueDays ?? 14),
  invoiceNote: s?.invoiceNote || '',
  refundPolicy: s?.refundPolicy || '',
});

// What is compared to decide whether there are unsaved changes.
const comparable = (f) => JSON.stringify({ ...f, accountNumberConfirm: '' });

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

  const save = async () => {
    const r = await run(
      () =>
        billingApi.savePaymentSettings(settingsPayload(form)),
      'Payment settings saved.'
    );
    setConfirming(false);
    // Keep what was saved on screen; the live settings catch up a moment later.
    if (r.ok) setForm((f) => ({ ...f, accountNumberConfirm: '' }));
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

  const changedAt = toMillis(saved?.updatedAt);

  return (
    <Page title="Payment settings" intro="What every invoice says about paying. Changes are written to the audit log.">
      <form onSubmit={submit} noValidate className="stack" style={{ gap: 18 }}>
        <ErrorNote error={settings.error} />
        {changedAt ? (
          <p className="hint" style={{ margin: 0 }}>Last changed by {saved.updatedByName || 'a super admin'} on {formatDateTime(changedAt)}.</p>
        ) : (
          <Banner tone="warn" title="Payments are not set up yet.">Invoices can’t say where to pay until these settings are saved.</Banner>
        )}
        {dirty && <Banner tone="info" title="You have unsaved changes.">Save them, or use Undo changes.</Banner>}

        <div className="settings-grid">
          <div className="stack" style={{ gap: 18, minWidth: 0 }}>
            <Card title="Bank account">
              <div className="stack">
                <p className="hint" style={{ margin: 0 }}>Printed on every invoice. Institutions pay into it by bank transfer and quote the invoice number; you record the payment with the bank reference.</p>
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

            <Card title="Invoices and refunds">
              <div className="stack">
                <Field label="Days to pay" hint="An invoice is due this many days after it is issued (0 to 90)." error={errors.dueDays}>
                  <input className="in num" inputMode="numeric" value={form.dueDays} onChange={set('dueDays')} style={{ maxWidth: 160 }} />
                </Field>
                <Field label="Note on every invoice" hint="Optional, e.g. who to contact about a bill." error={errors.invoiceNote}>
                  <textarea value={form.invoiceNote} onChange={set('invoiceNote')} maxLength={1000} />
                </Field>
                <Field label="Refund policy" error={errors.refundPolicy}>
                  <textarea value={form.refundPolicy} onChange={set('refundPolicy')} />
                </Field>
              </div>
            </Card>
          </div>

          <aside className="settings-preview" aria-label="What the invoice says">
            <Card title="What the invoice says">
              <div className="stack" style={{ gap: 14 }}>
                <dl className="kv">
                  <dt>Bank</dt><dd>{form.bank.trim() || <span className="hint">Not set</span>}</dd>
                  <dt>Account name</dt><dd>{form.accountName.trim() || <span className="hint">Not set</span>}</dd>
                  <dt>Account number</dt><dd className="mono">{form.accountNumber.trim() || <span className="hint">Not set</span>}</dd>
                  <dt>Reference</dt><dd>The invoice number</dd>
                  <dt>Pay within</dt><dd>{/^\d+$/.test(form.dueDays) ? `${form.dueDays} days` : '—'}</dd>
                </dl>
                {form.invoiceNote.trim() && (
                  <div>
                    <div className="lbl-sm">Note</div>
                    <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{form.invoiceNote.trim()}</p>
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

      <ClearOldBilling />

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
          <Banner tone="warn" title="Check it against the bank's papers.">From the moment you save, every invoice shows the new account, including unpaid ones that are opened again.</Banner>
        </Modal>
      )}
    </Page>
  );
}

// PEER-73: the billing records from before word pools were test data. They can be deleted here,
// once the super admin types DELETE and gives a reason; the audit log keeps the counts.
function ClearOldBilling() {
  const { busy, run } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const close = () => { setOpen(false); setReason(''); setTyped(''); setError(''); };
  const clear = async () => {
    const problem = reasonError(reason);
    if (problem) { setError(problem); return; }
    const r = await run(() => billingApi.clearLegacyBilling({ reason: reason.trim() }), 'Old billing records deleted.');
    if (r.ok) { setDone(r.result || {}); close(); }
  };

  return (
    <div style={{ marginTop: 18 }}>
      <Card title="Old billing records">
        <div className="stack">
          <p className="hint" style={{ margin: 0 }}>
            Payments by journal number, lecturer seats, single AI checks and the plans and subscriptions from before semester subscriptions.
            Deleting them does not touch invoices, semester subscriptions or the audit log.
          </p>
          {done && (
            <Banner tone="ok" title="Deleted.">
              {Object.entries(done).filter(([, n]) => typeof n === 'number').map(([k, n]) => `${n} ${k}`).join(' · ') || 'There was nothing left to delete.'}
            </Banner>
          )}
          <div><Button variant="ghostDanger" onClick={() => setOpen(true)}>Delete old billing records</Button></div>
        </div>
      </Card>
      {open && (
        <Modal
          title="Delete the old billing records?"
          onClose={close}
          footer={
            <>
              <Button variant="secondary" onClick={close}>Cancel</Button>
              <Button variant="danger" onClick={clear} disabled={busy || typed !== 'DELETE'}>{busy ? 'Deleting…' : 'Delete them'}</Button>
            </>
          }
        >
          <div className="stack">
            <Banner tone="warn" title="This can't be undone.">Only the counts are kept, in the audit log.</Banner>
            <Field label="Why" error={error}><textarea value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} /></Field>
            <Field label="Type DELETE to confirm"><input className="in mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
