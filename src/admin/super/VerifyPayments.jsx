// Super admin: check each payment against the bank statement, then approve (with a preview of
// the new period) or reject (with a required reason). Oldest pending first. PEER-36: a check panel
// puts what to look for in the statement side by side (journal number and reference to copy, the
// amount against the plan price, the app and the day), and each row says how long it has waited.
import React, { useMemo, useState } from 'react';
import { billingApi } from '../../api';
import { subscribePayments, subscribeSubscriptions } from '../../firebase/firestoreService';
import { REJECT_REASONS, formatNu, nextPeriod, toMillis } from '../../utils/billing.js';
import { PAYMENT_TABS, paymentCheck, paymentCounts, paymentRows, reasonError, waitingFor } from '../adminLogic';
import Icon from '../icons';
import { Banner, Button, Card, Chips, Empty, ErrorNote, Field, Loading, Modal, Page, Pill, Tabs, formatDate, formatDateTime, useAction, useLive, useToast } from '../ui';

/** A value to compare with the statement, with a Copy button. */
function CopyValue({ label, value }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copied.`);
    } catch {
      toast(`Copy failed. Select the ${label.toLowerCase()} and copy it.`, 'bad');
    }
  };
  return (
    <span className="copyval">
      <span className="mono">{value}</span>
      <Button size="sm" variant="secondary" onClick={copy} aria-label={`Copy ${label.toLowerCase()} ${value}`}><Icon name="copy" size={14} /> Copy</Button>
    </span>
  );
}

const TAB_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

export default function VerifyPayments() {
  const payments = useLive((cb) => subscribePayments(cb), []);
  const subs = useLive((cb) => subscribeSubscriptions(cb), []);
  const { busy, run } = useAction();
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState('');
  const [reasonErr, setReasonErr] = useState('');

  const list = useMemo(() => payments.data || [], [payments.data]);
  const counts = paymentCounts(list);
  const rows = useMemo(() => paymentRows(list, tab, search), [list, tab, search]);
  const subOf = (collegeId) => (subs.data || []).find((s) => s.id === collegeId) || null;

  if (payments.loading) return <Loading />;

  const isCheck = approving?.kind === 'check'; // one AI check of one document, not a plan

  const approve = async () => {
    const r = await run(() => billingApi.approvePayment(approving.id), isCheck ? `Approved. "${approving.fileName || approving.groupName}" can be checked once.` : `Approved. ${approving.collegeName}'s plan is updated.`);
    if (r.ok) setApproving(null);
  };

  const reject = async () => {
    const err = reasonError(reason);
    setReasonErr(err);
    if (err) return;
    const r = await run(() => billingApi.rejectPayment(rejecting.id, reason.trim()), 'Payment rejected. The payer can see the reason.');
    if (r.ok) setRejecting(null);
  };

  const preview = approving && !isCheck && nextPeriod({ current: subOf(approving.collegeId), days: approving.plan?.days || 0 });
  const check = approving && paymentCheck(approving);
  const now = Date.now();

  return (
    <Page title="Verify payments" intro="Check each journal number against the bank statement, then approve or reject. Oldest first.">
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={payments.error} />
        <Card>
          <div className="row between" style={{ gap: 16 }}>
            <Tabs label="Payment status" value={tab} onChange={setTab} tabs={PAYMENT_TABS.map((id) => ({ id, label: TAB_LABEL[id], count: counts[id] }))} />
            <div style={{ maxWidth: 300, flex: 1, minWidth: 200 }}>
              <label className="sr-only" htmlFor="pay-search">Search journal no. or reference</label>
              <input id="pay-search" className="in" placeholder="Search journal no. or reference" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          {rows.length === 0 ? (
            <Empty title={search ? 'No matching payments' : `No ${TAB_LABEL[tab].toLowerCase()} payments`}>
              {tab === 'pending' && !search ? 'New payments for plans and single AI checks appear here.' : null}
            </Empty>
          ) : (
            <div className="tw" style={{ marginTop: 8 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Sent</th><th scope="col">Institution or workspace</th><th scope="col">Plan</th><th scope="col" className="r">Amount</th>
                    <th scope="col">Journal no.</th><th scope="col">Reference</th><th scope="col">{tab === 'pending' ? 'Paid on' : 'Checked'}</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id}>
                      <td>{formatDateTime(toMillis(p.submittedAt))}{tab === 'pending' && <span className="s">waiting {waitingFor(p.submittedAt, now)}</span>}</td>
                      <td>{p.collegeName}<span className="s">{p.payerName || p.payerEmail}</span></td>
                      <td>{p.plan?.name}</td>
                      <td className="r num">{formatNu(p.amount)}</td>
                      <td className="mono">{p.journalNo}</td>
                      <td className="mono">{p.reference}</td>
                      <td>
                        {tab === 'pending' ? (
                          <>{p.paidOn}<span className="s">{p.method}</span></>
                        ) : (
                          <>
                            {formatDate(toMillis(p.reviewedAt))}<span className="s">{p.reviewerName}</span>
                            {p.status === 'rejected' && p.reason && <span className="s">{p.reason}</span>}
                          </>
                        )}
                      </td>
                      <td>
                        <div className="acts">
                          {p.status === 'pending' && (
                            <>
                              <Button size="sm" onClick={() => setApproving(p)} disabled={busy}>Check</Button>
                              <Button size="sm" variant="ghostDanger" onClick={() => { setRejecting(p); setReason(''); setReasonErr(''); }} disabled={busy}>Reject</Button>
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

      {approving && (
        <Modal
          wide
          title="Check this payment"
          onClose={() => setApproving(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setApproving(null)}>Close</Button>
              <Button variant="ghostDanger" onClick={() => { setRejecting(approving); setApproving(null); setReason(''); setReasonErr(''); }} disabled={busy}>Reject…</Button>
              <Button onClick={approve} disabled={busy}>{isCheck ? 'Approve the AI check' : 'Approve and start plan'}</Button>
            </>
          }
        >
          <p className="hint" style={{ margin: 0 }}>Find this payment in the bank statement. Approve only when every line matches.</p>
          <ul className="checklist" aria-label="Compare with the bank statement">
            <li>
              <span className="k">Journal number</span>
              <CopyValue label="Journal number" value={approving.journalNo} />
              <Pill tone="ok">First use</Pill>
            </li>
            <li>
              <span className="k">Amount</span>
              <span className="big num">{formatNu(check.amount)}</span>
              {check.expected == null ? null : check.amountMatches ? (
                <Pill tone="ok">Same as the {isCheck ? 'check' : 'plan'} price</Pill>
              ) : (
                <Pill tone="bad">Price is {formatNu(check.expected)}</Pill>
              )}
            </li>
            <li>
              <span className="k">Reference in the remarks</span>
              <CopyValue label="Reference" value={approving.reference} />
            </li>
            <li><span className="k">Paid with</span><span>{approving.method}</span></li>
            <li><span className="k">Paid on</span><span className="num">{approving.paidOn}</span><span className="hint">sent {formatDateTime(toMillis(approving.submittedAt))}, waiting {waitingFor(approving.submittedAt, now)}</span></li>
            <li><span className="k">Payer</span><span>{approving.payerName || '—'}<span className="s">{approving.payerEmail}</span></span></li>
          </ul>
          <p className="hint" style={{ margin: 0 }}>Peerlytics already refuses a journal number that was sent before, so a number here has not been used for another payment.</p>
          {isCheck ? (
            <dl className="kv">
              <dt>Workspace</dt><dd>{approving.groupName}</dd>
              <dt>Payer</dt><dd>{approving.payerName || approving.payerEmail}</dd>
              <dt>Gives</dt><dd>One writing and AI check of "{approving.fileName || 'the document'}" (no submission)</dd>
            </dl>
          ) : (
            <dl className="kv">
              <dt>Institution</dt><dd>{approving.collegeName}</dd>
              <dt>Plan</dt><dd>{approving.plan?.name} · {approving.plan?.seats} seats · {approving.plan?.days} days</dd>
              <dt>New period</dt><dd className="num">{formatDate(preview.startsAt)} – {formatDate(preview.endsAt)}</dd>
            </dl>
          )}
          {preview?.extendsCurrent && <Banner tone="info" title="Added to the end of the current plan.">They still have days left, so the new period starts when the current one ends.</Banner>}
        </Modal>
      )}

      {rejecting && (
        <Modal
          title="Reject this payment?"
          onClose={() => setRejecting(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRejecting(null)}>Cancel</Button>
              <Button variant="danger" onClick={reject} disabled={busy}>Reject payment</Button>
            </>
          }
        >
          <p style={{ margin: 0 }}>{rejecting.collegeName} · journal <span className="mono">{rejecting.journalNo}</span> · {formatNu(rejecting.amount)}</p>
          <Chips label="Common reasons" value={REJECT_REASONS.includes(reason) ? reason : null} onChange={(r) => { setReason(r); setReasonErr(''); }} options={REJECT_REASONS.map((r) => ({ id: r, label: r }))} />
          <Field label="Reason (the payer sees this)" error={reasonErr}>
            <textarea value={reason} onChange={(e) => { setReason(e.target.value); setReasonErr(''); }} />
          </Field>
        </Modal>
      )}

    </Page>
  );
}
