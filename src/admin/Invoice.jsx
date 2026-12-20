// PEER-73: an invoice, or the receipt for a paid one, laid out like a printed bill with the
// Peerlytics logo. Super admins and the institution's own college admins open it (firestore.rules
// let only them read invoices). "Print or save as PDF" uses the browser's print dialog; the
// print stylesheet (invoice.css) prints the sheet alone, on white A4.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LOGO_SRC } from '../constants/theme';
import { subscribePaymentSettings } from '../firebase/firestoreService';
import { formatNu } from '../utils/billing.js';
import { invoiceView } from './billingLogic';
import { useLive } from './ui';
import './invoice.css';

export default function Invoice({ invoice, onClose }) {
  const settings = useLive((cb) => subscribePaymentSettings(cb), []);
  const [receipt, setReceipt] = useState(false);
  const closeRef = useRef(null);
  const v = invoiceView(invoice, settings.data || {});
  const asReceipt = receipt && v.paid;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('pl-printing-invoice');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('pl-printing-invoice');
    };
  }, [onClose]);

  const title = asReceipt ? 'Receipt' : 'Invoice';

  return createPortal(
    <div className="pl-invoice-backdrop" role="dialog" aria-modal="true" aria-label={`${title} ${v.number}`}>
      <div className="pl-invoice-tools">
        {v.paid && (
          <div className="pl-invoice-switch" role="group" aria-label="Show">
            <button type="button" aria-pressed={!receipt} onClick={() => setReceipt(false)}>Invoice</button>
            <button type="button" aria-pressed={receipt} onClick={() => setReceipt(true)}>Receipt</button>
          </div>
        )}
        <button type="button" className="pl-invoice-btn primary" onClick={() => window.print()}>Print or save as PDF</button>
        <button type="button" className="pl-invoice-btn" ref={closeRef} onClick={onClose}>Close</button>
      </div>

      <article className="pl-invoice-sheet">
        {v.paid && !asReceipt && <div className="pl-stamp paid" aria-hidden="true">Paid<small>{v.paid.on}</small></div>}
        {v.status === 'void' && <div className="pl-stamp void" aria-hidden="true">Void</div>}

        <header className="pl-inv-head">
          <img src={LOGO_SRC} alt="Peerlytics" className="pl-inv-logo" />
          <div className="pl-inv-title">
            <h1>{title}</h1>
            <p className="pl-inv-no">{asReceipt ? `for invoice ${v.number}` : v.number}</p>
          </div>
        </header>

        <section className="pl-inv-meta">
          <div>
            <h2>Billed to</h2>
            <p className="pl-inv-strong">{v.billTo}</p>
          </div>
          <div>
            <h2>From</h2>
            <p className="pl-inv-strong">Peerlytics</p>
            {v.payTo.accountName && v.payTo.accountName !== 'Peerlytics' && <p>{v.payTo.accountName}</p>}
          </div>
          <dl className="pl-inv-dates">
            <dt>{asReceipt ? 'Invoice' : 'Invoice no.'}</dt><dd>{v.number}</dd>
            <dt>Issued</dt><dd>{v.issued}</dd>
            {asReceipt ? (
              <>
                <dt>Paid on</dt><dd>{v.paid.on}</dd>
              </>
            ) : (
              <>
                <dt>Due</dt><dd>{v.status === 'unpaid' ? v.due : '—'}</dd>
              </>
            )}
            <dt>Status</dt><dd className={`pl-inv-status s-${v.status}`}>{{ unpaid: 'Unpaid', paid: 'Paid', void: 'Void' }[v.status]}</dd>
          </dl>
        </section>

        <p className="pl-inv-for">
          <strong>{v.kind}</strong>
          {v.planName && <> · {v.planName}</>}
          {v.period && <> · {v.period}</>}
        </p>

        <table className="pl-inv-lines">
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col" className="r">Qty</th>
              <th scope="col" className="r">Unit price</th>
              <th scope="col" className="r">Amount</th>
            </tr>
          </thead>
          <tbody>
            {v.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.label}</td>
                <td className="r">{Number(l.qty).toLocaleString('en-IN')}</td>
                <td className="r">{formatNu(l.unitNu)} <span className="pl-inv-unit">{l.unitLabel}</span></td>
                <td className="r">{formatNu(l.amountNu)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={3} className="r">{asReceipt ? 'Amount received' : 'Total due'}</th>
              <td className="r pl-inv-total">{formatNu(asReceipt ? v.paid.amount : v.total)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="pl-inv-words">{asReceipt ? '' : 'Amount in words: '}{asReceipt ? `Received with thanks: ${v.totalWords}.` : `${v.totalWords}.`}</p>
        {v.words > 0 && (
          <p className="pl-inv-small">
            Includes {v.words.toLocaleString('en-IN')} AI-check words, counted for the text sent to the AI detector and the writing analysis.
          </p>
        )}

        {asReceipt ? (
          <section className="pl-inv-box">
            <h2>Payment received</h2>
            <dl className="pl-inv-kv">
              <dt>Bank transfer reference</dt><dd className="mono">{v.paid.bankRef}</dd>
              <dt>Received on</dt><dd>{v.paid.on}</dd>
              <dt>Into</dt><dd>{[v.payTo.bank, v.payTo.accountName].filter(Boolean).join(' · ') || '—'}</dd>
            </dl>
          </section>
        ) : v.status === 'unpaid' ? (
          <section className="pl-inv-box">
            <h2>How to pay</h2>
            {v.payTo.accountNumber ? (
              <dl className="pl-inv-kv">
                <dt>Bank</dt><dd>{v.payTo.bank}</dd>
                <dt>Account name</dt><dd>{v.payTo.accountName}</dd>
                <dt>Account number</dt><dd className="mono">{v.payTo.accountNumber}</dd>
                <dt>Reference</dt><dd className="mono">{v.number}</dd>
                <dt>Pay by</dt><dd>{v.due}</dd>
              </dl>
            ) : (
              <p>Peerlytics will send the bank details.</p>
            )}
            <p className="pl-inv-small">Put the invoice number in the transfer’s remarks so the payment can be matched. It starts the subscription once it is found in the bank statement.</p>
          </section>
        ) : v.status === 'paid' ? (
          <section className="pl-inv-box">
            <h2>Paid</h2>
            <p>Received on {v.paid?.on} · bank reference <span className="mono">{v.paid?.bankRef}</span>.</p>
          </section>
        ) : (
          <section className="pl-inv-box">
            <h2>This invoice is void</h2>
            <p>{v.voidReason || 'It will not be paid.'}</p>
          </section>
        )}

        {(v.note || v.refundPolicy) && (
          <section className="pl-inv-notes">
            {v.note && <p>{v.note}</p>}
            {v.refundPolicy && <p><strong>Refunds.</strong> {v.refundPolicy}</p>}
          </section>
        )}

        <footer className="pl-inv-foot">
          <span>Peerlytics · {window.location.host}</span>
          <span>{asReceipt ? 'This receipt was produced by Peerlytics from the recorded payment.' : 'This invoice was produced by Peerlytics.'}</span>
        </footer>
      </article>
    </div>,
    document.body
  );
}
