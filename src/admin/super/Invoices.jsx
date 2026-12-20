// Super admin: every invoice (PEER-73). Unpaid ones are matched with the bank statement: record the
// transfer's amount, day and reference, and the subscription starts (or the extra words or students
// are added). A bank reference can pay one invoice only. Void an invoice that won't be paid. Each
// invoice opens as a printable bill with the Peerlytics logo, and as a receipt once it is paid.
import React, { useMemo, useState } from 'react';
import { billingApi } from '../../api';
import { subscribeInvoices } from '../../firebase/firestoreService';
import { formatNu, isoDay, toMillis } from '../../utils/billing.js';
import {
  INVOICE_CSV_COLUMNS,
  INVOICE_KIND,
  INVOICE_PILL,
  INVOICE_TABS,
  day,
  invoiceCounts,
  invoiceCsvRows,
  invoicePaymentErrors,
  invoicePaymentPayload,
  invoiceRows,
  isOverdue,
  words,
} from '../billingLogic';
import { reasonError } from '../adminLogic';
import { downloadCsv } from '../csv';
import Icon from '../icons';
import Invoice from '../Invoice';
import { Banner, Button, Card, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, Tabs, useAction, useLive } from '../ui';

const TAB_LABEL = { unpaid: 'Unpaid', paid: 'Paid', void: 'Void' };

export default function Invoices() {
  const invoices = useLive((cb) => subscribeInvoices(cb), []);
  const { busy, run } = useAction();
  const [tab, setTab] = useState('unpaid');
  const [search, setSearch] = useState('');
  const [paying, setPaying] = useState(null); // { invoice, form }
  const [voiding, setVoiding] = useState(null); // { invoice, reason }
  const [viewing, setViewing] = useState(null);
  const [errors, setErrors] = useState({});

  const list = useMemo(() => (invoices.data || []).map((i) => ({ ...i, number: i.number || i.id })), [invoices.data]);
  const counts = invoiceCounts(list);
  const rows = useMemo(() => invoiceRows(list, tab, search), [list, tab, search]);
  if (invoices.loading) return <Loading />;

  const today = isoDay(Date.now());
  const openPay = (invoice) => {
    setErrors({});
    setPaying({ invoice, form: { amountNu: String(invoice.totalNu), paidOn: today, bankRef: '' } });
  };
  const setPay = (key) => (e) => {
    setPaying((p) => ({ ...p, form: { ...p.form, [key]: e.target.value } }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };
  const pay = async () => {
    const e = invoicePaymentErrors(paying.form, paying.invoice, today);
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await run(() => billingApi.payInvoice(paying.invoice.number, invoicePaymentPayload(paying.form)), `Invoice ${paying.invoice.number} is paid. ${paying.invoice.collegeName}'s admins were told.`);
    if (r.ok) setPaying(null);
  };
  const voidIt = async () => {
    const err = reasonError(voiding.reason);
    setErrors({ reason: err });
    if (err) return;
    const r = await run(() => billingApi.voidInvoice(voiding.invoice.number, voiding.reason.trim()), `Invoice ${voiding.invoice.number} is void.`);
    if (r.ok) setVoiding(null);
  };
  const exportCsv = () => downloadCsv('peerlytics-invoices', invoiceCsvRows(list), INVOICE_CSV_COLUMNS);

  return (
    <Page
      title="Invoices"
      intro="Match unpaid invoices with the bank statement and record the transfer. Due first."
      actions={<Button variant="secondary" onClick={exportCsv} disabled={!list.length}><Icon name="download" size={18} /> Export CSV</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={invoices.error} />
        <Card>
          <div className="row between" style={{ gap: 16 }}>
            <Tabs label="Invoice status" value={tab} onChange={setTab} tabs={INVOICE_TABS.map((id) => ({ id, label: TAB_LABEL[id], count: counts[id] }))} />
            <div style={{ maxWidth: 320, flex: 1, minWidth: 200 }}>
              <label className="sr-only" htmlFor="inv-search">Search invoice number, institution or bank reference</label>
              <input id="inv-search" className="in" placeholder="Invoice no., institution or bank reference" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          {rows.length === 0 ? (
            <Empty title={search ? 'No matching invoices' : `No ${TAB_LABEL[tab].toLowerCase()} invoices`}>
              {tab === 'unpaid' && !search ? 'Invoices are issued from Subscriptions: a new semester, extra words or more students.' : null}
            </Empty>
          ) : (
            <div className="tw" style={{ marginTop: 8 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Invoice</th><th scope="col">Institution</th><th scope="col">For</th><th scope="col" className="r">Total</th>
                    <th scope="col">{tab === 'paid' ? 'Paid' : tab === 'void' ? 'Why' : 'Due'}</th><th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((i) => (
                    <tr key={i.number}>
                      <td className="mono">{i.number}<span className="s">{day(toMillis(i.issuedAt))}</span></td>
                      <td>{i.collegeName}</td>
                      <td>{INVOICE_KIND[i.kind] || i.kind}<span className="s">{i.planName}{i.seats ? ` · ${i.seats} students` : ''}{i.words ? ` · ${words(i.words)}` : ''}</span></td>
                      <td className="r num">{formatNu(i.totalNu)}</td>
                      <td>
                        {tab === 'unpaid' && <>{day(i.dueOn)}{isOverdue(i) && <span className="s"><Pill tone="bad">Overdue</Pill></span>}</>}
                        {tab === 'paid' && <>{day(i.payment?.paidOn)}<span className="s mono">{i.payment?.bankRef}</span></>}
                        {tab === 'void' && <span className="s">{i.voidReason}</span>}
                      </td>
                      <td>
                        <div className="acts">
                          <Button size="sm" variant="secondary" onClick={() => setViewing(i)}>{i.status === 'paid' ? 'Invoice and receipt' : 'View'}</Button>
                          {i.status === 'unpaid' && (
                            <>
                              <Button size="sm" onClick={() => openPay(i)} disabled={busy}>Record payment</Button>
                              <Button size="sm" variant="ghostDanger" onClick={() => { setErrors({}); setVoiding({ invoice: i, reason: '' }); }} disabled={busy}>Void</Button>
                            </>
                          )}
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

      {paying && (
        <Modal
          title={`Record the payment for ${paying.invoice.number}`}
          onClose={() => setPaying(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setPaying(null)}>Cancel</Button>
              <Button onClick={pay} disabled={busy}>Record payment</Button>
            </>
          }
        >
          <p className="hint" style={{ margin: 0 }}>Find the transfer in the bank statement. Record it only when the amount and the reference match.</p>
          <dl className="kv">
            <dt>Institution</dt><dd>{paying.invoice.collegeName}</dd>
            <dt>For</dt><dd>{INVOICE_KIND[paying.invoice.kind]} · {paying.invoice.planName}</dd>
            <dt>Invoice total</dt><dd className="num">{formatNu(paying.invoice.totalNu)}</dd>
          </dl>
          <div className="grid3">
            <Field label="Amount received (Nu.)" error={errors.amountNu}><input className="in num" inputMode="numeric" value={paying.form.amountNu} onChange={setPay('amountNu')} /></Field>
            <Field label="Received on" error={errors.paidOn}><input type="date" className="in" max={today} value={paying.form.paidOn} onChange={setPay('paidOn')} /></Field>
            <Field label="Bank reference" hint="Journal number from the statement." error={errors.bankRef}><input className="in mono" value={paying.form.bankRef} onChange={setPay('bankRef')} /></Field>
          </div>
          <Banner tone="info" title="What happens">
            {paying.invoice.kind === 'subscription' ? 'The subscription runs from its first day.' : paying.invoice.kind === 'topup' ? `${words(paying.invoice.words)} are added to the pool.` : `${paying.invoice.seats} students and ${words(paying.invoice.words)} are added.`} A bank reference can pay only one invoice.
          </Banner>
        </Modal>
      )}

      {voiding && (
        <Modal
          title={`Void ${voiding.invoice.number}?`}
          onClose={() => setVoiding(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setVoiding(null)}>Cancel</Button>
              <Button variant="danger" onClick={voidIt} disabled={busy}>Void invoice</Button>
            </>
          }
        >
          <p style={{ margin: 0 }}>{voiding.invoice.kind === 'subscription' ? 'Its subscription is cancelled too.' : 'Nothing is added.'} The institution’s admins see your reason on the invoice.</p>
          <Field label="Reason" error={errors.reason}>
            <textarea value={voiding.reason} onChange={(e) => { setVoiding((v) => ({ ...v, reason: e.target.value })); setErrors({}); }} />
          </Field>
        </Modal>
      )}

      {viewing && <Invoice invoice={viewing} onClose={() => setViewing(null)} />}
    </Page>
  );
}
